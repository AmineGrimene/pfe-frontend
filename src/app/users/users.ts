import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { finalize, Observable } from 'rxjs';
import { AuthService, type Role } from '../auth.service';
import { matchesSearch, searchTerms } from '../admin/list-search';
import { type User, UsersService } from './users.service';

@Component({
  selector: 'app-users',
  imports: [ReactiveFormsModule],
  templateUrl: './users.html',
  styleUrls: ['../admin/admin-page.css', '../admin/admin-list.css']
})
export class Users implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly usersService = inject(UsersService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);

  readonly users = signal<User[]>([]);
  readonly query = signal('');
  readonly roleFilter = signal('');
  readonly statusFilter = signal('');
  readonly filteredUsers = computed(() => {
    const terms = searchTerms(this.query());
    const role = this.roleFilter();
    const status = this.statusFilter();
    return this.users().filter(user =>
      (!role || user.role === role) &&
      (!status || user.active === (status === 'active')) &&
      matchesSearch(terms, `${user.firstName} ${user.lastName} ${user.email}`)
    );
  });
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly listError = signal('');
  readonly actionError = signal('');
  readonly formOpen = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly roles: Role[] = ['ADMIN', 'MANAGER', 'COLLABORATEUR'];
  readonly form = this.fb.nonNullable.group({
    firstName: ['', Validators.required],
    lastName: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    role: this.fb.nonNullable.control<Role>('COLLABORATEUR', Validators.required),
    password: ['', Validators.required]
  });

  ngOnInit(): void {
    this.loadUsers();
  }

  resetFilters(): void {
    this.query.set('');
    this.roleFilter.set('');
    this.statusFilter.set('');
  }

  logout(): void {
    this.auth.logout();
    void this.router.navigate(['/login'], { replaceUrl: true, state: { sessionExpired: true } });
  }

  loadUsers(): void {
    this.listError.set('');
    this.loading.set(true);
    this.usersService.list().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false))
    ).subscribe({
      next: users => this.users.set(users),
      error: (error: HttpErrorResponse) => this.showError(error, this.listError)
    });
  }

  openForm(user?: User): void {
    this.actionError.set('');
    this.editingId.set(user?.id ?? null);
    this.form.reset({
      firstName: user?.firstName ?? '',
      lastName: user?.lastName ?? '',
      email: user?.email ?? '',
      role: user?.role ?? 'COLLABORATEUR',
      password: ''
    });
    const password = this.form.controls.password;
    if (user) password.disable();
    else password.enable();
    this.formOpen.set(true);
  }

  closeForm(): void {
    this.form.controls.password.reset();
    this.formOpen.set(false);
    this.actionError.set('');
  }

  submit(): void {
    if (this.saving() || this.loading()) return;

    this.actionError.set('');
    this.form.markAllAsTouched();
    const { firstName, lastName, email, role, password } = this.form.getRawValue();
    if (this.form.invalid || !firstName.trim() || !lastName.trim()) {
      this.actionError.set('Renseignez tous les champs et saisissez une adresse e-mail valide.');
      return;
    }

    const user = { firstName: firstName.trim(), lastName: lastName.trim(), email, role };
    const id = this.editingId();
    const request = id === null
      ? this.usersService.create({ ...user, password })
      : this.usersService.update(id, user);
    this.save(request, () => this.closeForm());
  }

  toggleStatus(user: User): void {
    if (this.saving()) return;
    this.save(this.usersService.setActive(user.id, !user.active));
  }

  private save(request: Observable<unknown>, onSuccess?: () => void): void {
    this.actionError.set('');
    this.saving.set(true);
    request.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.saving.set(false))
    ).subscribe({
      next: () => {
        onSuccess?.();
        this.loadUsers();
      },
      error: (error: HttpErrorResponse) => this.showError(error, this.actionError)
    });
  }

  private showError(error: HttpErrorResponse, notice: WritableSignal<string>): void {
    switch (error.status) {
      case 0:
        notice.set('Impossible de joindre le serveur.');
        break;
      case 400:
        notice.set('La demande est invalide. Vérifiez les informations saisies.');
        break;
      case 401:
        this.logout();
        break;
      case 403:
        notice.set('Vous n’avez pas l’autorisation d’effectuer cette opération.');
        break;
      case 404:
        notice.set('L’utilisateur demandé est introuvable.');
        break;
      case 409:
        notice.set('Cette opération est en conflit avec les données existantes. Vérifiez notamment l’adresse e-mail.');
        break;
      default:
        notice.set('Une erreur est survenue. Réessayez dans un instant.');
    }
  }
}
