import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { finalize, Observable, of, switchMap } from 'rxjs';
import { AuthService, type Role } from '../auth.service';
import { matchesSearch, searchTerms } from '../admin/list-search';
import { type User, UsersService } from './users.service';

import { ProjectAssignments } from '../project-assignments';

@Component({
  selector: 'app-users',
  imports: [ReactiveFormsModule, ProjectAssignments],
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
  readonly target = signal<User | null>(null);
  readonly notice = signal('');
  readonly current = computed(() => this.users().find(u => u.id === this.editingId()));
  readonly managers = computed(() => {
    const users = this.users();
    const byId = new Map(users.map(user => [user.id, user]));
    return users.filter(user => {
      if (!user.active || user.role !== 'MANAGER') return false;
      const visited = new Set<number>();
      for (let node: User | undefined = user; node; node = byId.get(node.managerId ?? -1)) {
        if (node.id === this.editingId() || visited.has(node.id)) return false;
        visited.add(node.id);
      }
      return true;
    });
  });
  readonly currentManager = computed(() => this.users().find(u => u.id === this.current()?.managerId));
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
    managerId: this.fb.control<number | null>(null),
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
    this.notice.set('');
    this.editingId.set(user?.id ?? null);
    this.form.reset({
      firstName: user?.firstName ?? '',
      lastName: user?.lastName ?? '',
      email: user?.email ?? '',
      role: user?.role ?? 'COLLABORATEUR',
      managerId: user?.managerId ?? null,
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

  canHaveManager(role: Role): boolean {
    return role === 'COLLABORATEUR' || role === 'MANAGER';
  }

  submit(): void {
    if (this.saving() || this.loading()) return;

    this.actionError.set('');
    this.form.markAllAsTouched();
    const { firstName, lastName, email, role, password, managerId } = this.form.getRawValue();
    if (this.form.invalid || !firstName.trim() || !lastName.trim()) {
      this.actionError.set('Renseignez tous les champs et saisissez une adresse e-mail valide.');
      return;
    }

    const user = { firstName: firstName.trim(), lastName: lastName.trim(), email, role };
    const id = this.editingId();
    const current = this.current();
    const changed = this.canHaveManager(role) && managerId !== (current?.managerId ?? null);
    if (changed && managerId !== null && !this.managers().some(m => m.id === managerId)) {
      this.actionError.set('Choisissez un manager actif et éligible.');
      return;
    }
    const unchanged = current && current.firstName === user.firstName && current.lastName === user.lastName
      && current.email === email && current.role === role;
    const request = id === null
      ? this.usersService.create({ ...user, password })
      : unchanged ? of(current) : this.usersService.update(id, user);

    this.saving.set(true);
    let linking = false;
    request.pipe(
      switchMap(saved => {
        if (!changed) return of(saved);
        linking = true;
        return this.usersService.setManager(saved.id, managerId);
      }),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.saving.set(false))
    ).subscribe({
      next: saved => {
        this.closeForm();
        this.loadUsers();
        this.notice.set(id === null ? 'Compte créé.' : 'Utilisateur enregistré.');
        if (id === null && role === 'COLLABORATEUR') this.target.set(saved);
      },
      error: (error: HttpErrorResponse) => {
        if (!linking || error.status === 401) {
          this.showError(error, this.actionError);
          return;
        }
        this.closeForm();
        this.loadUsers();
        const prefix = id === null ? 'Compte créé.' : 'Compte conservé.';
        const reason = error.status === 409 ? ' Vérifiez le statut du manager et la hiérarchie.'
          : error.status === 403 ? ' Accès refusé.' : ' Vérifiez la connexion et les utilisateurs.';
        this.actionError.set(prefix + ' Rattachement non confirmé.' + reason + ' Réessayez via Modifier.');
      }
    });
  }

  toggleStatus(user: User): void {
    if (this.saving()) return;
    this.notice.set('');
    this.save(this.usersService.setActive(user.id, !user.active));
  }

  private save(request: Observable<unknown>): void {
    this.actionError.set('');
    this.saving.set(true);
    request.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.saving.set(false))
    ).subscribe({
      next: () => {
        this.notice.set('Statut enregistré.');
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
