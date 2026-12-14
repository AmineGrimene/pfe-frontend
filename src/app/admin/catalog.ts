import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, Observable } from 'rxjs';
import { AuthService } from '../auth.service';
import { CatalogService, type CatalogItem, type CatalogResource } from './catalog.service';
import { matchesSearch, searchTerms } from './list-search';

@Component({
  selector: 'app-catalog',
  imports: [ReactiveFormsModule],
  templateUrl: './catalog.html',
  styleUrls: ['./admin-page.css', './admin-list.css', './catalog.css']
})
export class Catalog implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly resource = this.route.snapshot.data['resource'] as CatalogResource;
  private readonly service = inject(CatalogService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly isProjects = this.resource === 'projects';
  readonly title = this.isProjects ? 'Gestion des projets' : 'Gestion des activités';
  readonly createLabel = this.isProjects ? 'Créer un projet' : 'Créer une activité';
  readonly editLabel = this.isProjects ? 'Modifier le projet' : 'Modifier l’activité';
  readonly emptyLabel = this.isProjects ? 'Aucun projet.' : 'Aucune activité.';
  readonly items = signal<CatalogItem[]>([]);
  readonly query = signal('');
  readonly typeFilter = signal('');
  readonly statusFilter = signal('');
  readonly filteredItems = computed(() => {
    const terms = searchTerms(this.query());
    const type = this.typeFilter();
    const status = this.statusFilter();
    return this.items().filter(item =>
      (!type || item.type === type) &&
      (!status || item.active === (status === 'active')) &&
      matchesSearch(terms, `${item.name} ${item.description ?? ''}`)
    );
  });
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly listError = signal('');
  readonly actionError = signal('');
  readonly formOpen = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', Validators.required],
    description: ['']
  });

  ngOnInit(): void {
    this.load();
  }

  resetFilters(): void {
    this.query.set('');
    this.typeFilter.set('');
    this.statusFilter.set('');
  }

  load(): void {
    this.listError.set('');
    this.loading.set(true);
    this.service.list(this.resource, !this.isProjects).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false))
    ).subscribe({
      next: items => this.items.set(items),
      error: (error: HttpErrorResponse) => this.listError.set(this.errorMessage(error))
    });
  }

  openForm(item?: CatalogItem): void {
    this.actionError.set('');
    this.editingId.set(item?.id ?? null);
    this.form.reset({ name: item?.name ?? '', description: item?.description ?? '' });
    this.formOpen.set(true);
  }

  closeForm(): void {
    this.formOpen.set(false);
    this.actionError.set('');
  }

  submit(): void {
    if (this.saving()) return;

    const { name, description } = this.form.getRawValue();
    const input = { name: name.trim(), description: description.trim() };
    if (!input.name) {
      this.actionError.set('Saisissez un nom.');
      return;
    }

    const id = this.editingId();
    const request = id === null
      ? this.service.create(this.resource, input)
      : this.service.update(this.resource, id, input);
    this.save(request, () => {
      this.closeForm();
      this.load();
    });
  }

  toggleStatus(item: CatalogItem): void {
    if (this.saving() || this.formOpen()) return;

    this.save(this.service.setActive(this.resource, item.id, !item.active), updated => {
      this.items.update(items => items.map(current =>
        current.id === updated.id ? { ...current, ...updated } : current
      ));
    });
  }

  private save(request: Observable<CatalogItem>, onSuccess: (item: CatalogItem) => void): void {
    this.actionError.set('');
    this.saving.set(true);
    request.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.saving.set(false))
    ).subscribe({
      next: onSuccess,
      error: (error: HttpErrorResponse) => this.actionError.set(this.errorMessage(error))
    });
  }

  private errorMessage(error: HttpErrorResponse): string {
    switch (error.status) {
      case 0: return 'Impossible de joindre le serveur.';
      case 400: return 'Le formulaire est invalide. Vérifiez les informations saisies.';
      case 401:
        this.auth.logout();
        void this.router.navigate(['/login'], { replaceUrl: true, state: { sessionExpired: true } });
        return 'La session est invalide ou expirée. Reconnectez-vous.';
      case 403: return 'Vous n’avez pas l’autorisation d’effectuer cette opération.';
      case 404: return this.isProjects ? 'Le projet est introuvable.' : 'L’activité est introuvable.';
      case 409: return 'Ce nom est déjà utilisé.';
      default: return 'Une erreur est survenue. Réessayez dans un instant.';
    }
  }
}
