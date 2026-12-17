import { injectReturnPeriod } from '../page-navigation';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { BehaviorSubject, catchError, map, of, startWith, switchMap } from 'rxjs';
import type { CraStatus } from '../cra/cra.service';
import { ManagerLayout } from './manager-layout';
import { ProjectPortfolio } from '../project-portfolio';
import { ManagerService, type ManagerDashboardResponse } from './manager.service';

type DashboardState =
  | { kind: 'loading' }
  | { kind: 'ready'; dashboard: ManagerDashboardResponse }
  | { kind: 'error'; message: string };

@Component({
  selector: 'app-manager-dashboard',
  imports: [RouterLink, ProjectPortfolio],
  templateUrl: './manager-dashboard.html',
  styleUrls: ['../admin/admin-page.css', './manager-dashboard.css', '../leave/dashboard-leave.css']
})
export class ManagerDashboard {
  readonly portfolio = viewChild(ProjectPortfolio);
  private readonly api = inject(ManagerService);
  protected readonly layout = inject(ManagerLayout);
  readonly pendingLeaves = this.layout.pendingLeaveCount;
  private readonly today = new Date();
  private readonly period = new BehaviorSubject(injectReturnPeriod() ?? {
    year: this.today.getFullYear(),
    month: this.today.getMonth() + 1
  });
  navigationPeriod() {
    return this.selectedPeriod;
  }

  private readonly percentage = new Intl.NumberFormat('fr-FR', {
    style: 'percent',
    maximumFractionDigits: 1
  });

  readonly years = Array.from({ length: 11 }, (_, index) => this.today.getFullYear() + 1 - index);
  readonly months = [
    'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
  ];
  readonly labels: Record<CraStatus | 'NON_COMMENCE', string> = {
    BROUILLON: 'Brouillon',
    SOUMIS: 'Soumis',
    REJETE: 'Rejeté',
    VALIDE: 'Validé',
    NON_COMMENCE: 'Non commencé'
  };
  private readonly statuses = ['BROUILLON', 'SOUMIS', 'REJETE', 'VALIDE', 'NON_COMMENCE'] as const;

  readonly state = toSignal(this.period.pipe(
    switchMap(({ year, month }) => this.api.dashboard(year, month).pipe(
      map((dashboard): DashboardState => ({ kind: 'ready', dashboard })),
      catchError((error: HttpErrorResponse) => of<DashboardState>({
        kind: 'error',
        message: this.errorMessage(error)
      })),
      startWith<DashboardState>({ kind: 'loading' })
    ))
  ), { requireSync: true });

  readonly distribution = computed(() => {
    const state = this.state();
    if (state.kind !== 'ready') return [];

    const { craCounts, withoutCraCount, directCollaboratorCount } = state.dashboard;
    return this.statuses.map(status => {
      const count = status === 'NON_COMMENCE' ? withoutCraCount : craCounts[status];
      return {
        status,
        count,
        width: directCollaboratorCount ? (count / directCollaboratorCount) * 100 : 0
      };
    });
  });

  readonly priorities = computed(() => {
    const result = this.state();
    if (result.kind !== 'ready') return [];
    return (['REJETE', 'NON_COMMENCE', 'BROUILLON'] as const).map(status => ({
      status,
      members: result.dashboard.requiresAction.filter(member => member.status === status)
    })).filter(group => group.members.length);
  });

  readonly validationRate = computed(() => {
    const state = this.state();
    if (state.kind !== 'ready' || !state.dashboard.directCollaboratorCount) return '';
    return this.percentage.format(state.dashboard.craCounts.VALIDE / state.dashboard.directCollaboratorCount);
  });

  get selectedPeriod() {
    return this.period.value;
  }

  changePeriod(field: 'year' | 'month', value: string): void {
    this.period.next({ ...this.selectedPeriod, [field]: Number(value) });
  }

  retry(): void {
    this.period.next(this.selectedPeriod);
  }

  private errorMessage(error: HttpErrorResponse): string {
    switch (error.status) {
      case 401:
        this.layout.logout(true);
        return 'Votre session a expiré.';
      case 403:
        return 'Vous n’avez pas accès au tableau de bord.';
      case 0:
        return 'Impossible de joindre le serveur.';
      default:
        return 'Impossible de charger le tableau de bord pour cette période.';
    }
  }
}
