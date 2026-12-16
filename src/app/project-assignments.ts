import { HttpErrorResponse } from '@angular/common/http';
import { AfterViewInit, Component, computed, DestroyRef, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { concatMap, forkJoin, from, toArray } from 'rxjs';
import { CatalogService, type CatalogItem } from './admin/catalog.service';
import { matchesSearch, searchTerms } from './admin/list-search';
import type { User } from './users/users.service';

@Component({
  selector: 'app-project-assignments',
  templateUrl: './project-assignments.html',
  styleUrls: ['./admin/admin-page.css', './project-assignments.css']
})
export class ProjectAssignments implements AfterViewInit {
  readonly member = input.required<Pick<User, 'id' | 'firstName' | 'lastName'> & { active?: boolean }>();
  readonly saved = output<void>();
  readonly closed = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly catalog = inject(CatalogService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly projects = signal<CatalogItem[]>([]);
  readonly initial = signal(new Set<number>());
  readonly selected = signal(new Set<number>());
  readonly query = signal('');
  readonly state = signal<'loading' | 'ready' | 'saving' | 'failed'>('loading');
  readonly error = signal('');
  readonly visible = computed(() => {
    const terms = searchTerms(this.query());
    return this.projects().filter(p => matchesSearch(terms, p.name));
  });
  readonly changes = computed(() => this.projects().filter(p =>
    this.initial().has(p.id) !== this.selected().has(p.id)));

  ngAfterViewInit(): void {
    this.dialog().nativeElement.showModal();
    this.load();
  }

  load(): void {
    this.state.set('loading');
    this.query.set('');
    forkJoin({
      available: this.catalog.availableProjects(),
      assigned: this.catalog.assignedProjects(this.member().id)
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ available, assigned }) => {
        const projects = new Map(assigned.map(p => [p.id, p]));
        for (const project of available) {
          if (project.active && !projects.has(project.id)) projects.set(project.id, project);
        }
        this.projects.set([...projects.values()]);
        this.initial.set(new Set(assigned.map(p => p.id)));
        this.selected.set(new Set(this.initial()));
        this.state.set('ready');
      },
      error: (error: HttpErrorResponse) => {
        this.error.set(this.message(error));
        this.state.set('failed');
      }
    });
  }

  toggle(id: number, checked: boolean): void {
    const next = new Set(this.selected());
    if (checked) next.add(id);
    else next.delete(id);
    this.selected.set(next);
  }

  save(): void {
    if (this.state() !== 'ready' || !this.changes().length) return;
    this.state.set('saving');
    this.error.set('');
    const selected = this.selected();
    from(this.changes()).pipe(
      concatMap(p => this.catalog.setAssignment(this.member().id, p.id, selected.has(p.id))),
      toArray(),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.saved.emit();
        this.dialog().nativeElement.close();
      },
      error: (error: HttpErrorResponse) => {
        this.partial.set(true);
        this.error.set(this.message(error));
        this.load();
      }
    });
  }

  readonly partial = signal(false);

  private message(error: HttpErrorResponse): string {
    switch (error.status) {
      case 401: return 'Session expirée. Reconnectez-vous.';
      case 403: return 'Accès refusé. Vérifiez le rattachement à votre équipe.';
      case 404: return 'Utilisateur ou projet introuvable.';
      case 409: return 'L’utilisateur et le projet doivent être actifs pour une nouvelle affectation.';
      default: return 'Impossible de terminer la demande. Vérifiez la connexion et réessayez.';
    }
  }
}
