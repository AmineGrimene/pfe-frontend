import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LeaveService } from '../leave/leave.service';
import { catchError, forkJoin, map, of, startWith, Subject, switchMap } from 'rxjs';
import type { Role } from '../auth.service';
import { UsersService } from '../users/users.service';
import { Admin } from './admin';
import { CatalogService } from './catalog.service';
import { ProjectPortfolio } from '../project-portfolio';

interface AdminStatistics {
  cards: { title: string; link: string; icon: string; total: number; active: number }[];
  byRole: Record<Role, number>;
  activeByRole: Record<Role, number>;
}

@Component({
  selector: 'app-admin-overview',
  imports: [RouterLink, ProjectPortfolio],
  templateUrl: './admin-overview.html',
  styleUrls: ['./admin-page.css', './admin-overview.css', '../leave/dashboard-leave.css']
})
export class AdminOverview {
  readonly leaveYear = new Date().getFullYear();
  readonly leaveStats = toSignal(inject(LeaveService).balances(this.leaveYear).pipe(
    map(rows => ({
      total: rows.length,
      zero: rows.filter(row => row.balance.allocatedDays === 0).length
    })),
    catchError(() => of(null))
  ));

  protected readonly admin = inject(Admin);
  readonly portfolio = viewChild(ProjectPortfolio);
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
            { title: 'Utilisateurs actifs', link: '/admin/users', icon: 'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21a8 7 0 0 1 16 0M17 4q6 4 0 8M19 15q3 1 3 5', ...this.count(users) },
            { title: 'Projets actifs', link: '/admin/projects', icon: 'M2 6q0-2 2-2h6l3 3h7q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM2 10h20', ...this.count(projects) },
            { title: 'Activités actives', link: '/admin/activities', icon: 'M9 5h12M9 12h12M9 19h12M2 5l1 1 3-3M2 12l1 1 3-3M2 19l1 1 3-3', ...this.count(activities) }
          ],
          byRole: { ADMIN: 0, MANAGER: 0, COLLABORATEUR: 0 },
          activeByRole: { ADMIN: 0, MANAGER: 0, COLLABORATEUR: 0 }
        };
        for (const user of users) {
          stats.byRole[user.role]++;
          if (user.active) stats.activeByRole[user.role]++;
        }
        return { kind: 'ready' as const, stats, users, projects };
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
