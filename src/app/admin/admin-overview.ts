import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of, startWith, Subject, switchMap } from 'rxjs';
import type { Role } from '../auth.service';
import { UsersService } from '../users/users.service';
import { Admin } from './admin';
import { CatalogService } from './catalog.service';

interface AdminStatistics {
  cards: { title: string; link: string; action: string; total: number; active: number }[];
  byRole: Record<Role, number>;
}

@Component({
  selector: 'app-admin-overview',
  imports: [RouterLink],
  templateUrl: './admin-overview.html',
  styleUrls: ['./admin-page.css', './admin-overview.css']
})
export class AdminOverview {
  private readonly admin = inject(Admin);
  private readonly users = inject(UsersService);
  private readonly catalog = inject(CatalogService);
  private readonly refresh = new Subject<void>();

  readonly roles: { key: Role; label: string }[] = [
    { key: 'ADMIN', label: 'Administrateurs' },
    { key: 'MANAGER', label: 'Managers' },
    { key: 'COLLABORATEUR', label: 'Collaborateurs' }
  ];

  readonly view = toSignal(this.refresh.pipe(
    startWith(undefined),
    switchMap(() => forkJoin({
      users: this.users.list(),
      projects: this.catalog.list('projects'),
      activities: this.catalog.list('activities')
    }).pipe(
      map(({ users, projects, activities }) => {
        const stats: AdminStatistics = {
          cards: [
            { title: 'Utilisateurs', link: '/admin/users', action: 'Gérer les utilisateurs', ...this.count(users) },
            { title: 'Projets', link: '/admin/projects', action: 'Gérer les projets', ...this.count(projects) },
            { title: 'Activités de travail', link: '/admin/activities', action: 'Gérer les activités', ...this.count(activities) }
          ],
          byRole: { ADMIN: 0, MANAGER: 0, COLLABORATEUR: 0 }
        };
        for (const user of users) stats.byRole[user.role]++;
        return { kind: 'ready' as const, stats };
      }),
      catchError((error: HttpErrorResponse) => {
        if (error.status === 401) this.admin.logout(true);
        return of({ kind: 'error' as const, message: error.status === 403
          ? 'Vous n’avez pas accès aux données du tableau de bord.'
          : 'Impossible de charger les statistiques. Réessayez dans un instant.' });
      }),
      startWith({ kind: 'loading' as const })
    ))
  ), { requireSync: true });

  retry(): void {
    this.refresh.next();
  }

  private count(items: readonly { active: boolean }[]) {
    return { total: items.length, active: items.filter(item => item.active === true).length };
  }
}
