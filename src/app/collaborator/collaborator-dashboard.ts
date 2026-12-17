import { Avatar } from '../avatar';
import { injectReturnPeriod } from '../page-navigation';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LeaveService } from '../leave/leave.service';
import { BehaviorSubject, type Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
import { HierarchyService } from '../organization/hierarchy.service';
import { CraPdfExport } from '../cra/cra-pdf-export';
import { CraService, type CraResponse } from '../cra/cra.service';
import { craDays, craMonths, craStatusLabels } from './collaborator-cra';
import { CollaboratorLayout } from './collaborator-layout';

@Component({
  selector: 'app-collaborator-dashboard',
  imports: [RouterLink, CraPdfExport, Avatar],
  templateUrl: './collaborator-dashboard.html',
  styleUrls: ['../admin/admin-page.css', './collaborator-pages.css', './collaborator-dashboard.css', '../leave/dashboard-leave.css']
})
export class CollaboratorDashboard {
  private readonly leaves = inject(LeaveService);
  readonly leaveYear = new Date().getFullYear();
  readonly leaveBalance = toSignal(this.leaves.balance(this.leaveYear).pipe(
    catchError(() => of(null))
  ));
  readonly pendingLeaves = toSignal(this.leaves.myRequests().pipe(
    map(requests => requests.filter(request => request.status === 'EN_ATTENTE').length),
    catchError(() => of(null))
  ));

  private readonly service = inject(CraService);
  protected readonly layout = inject(CollaboratorLayout);
  private readonly today = new Date();
  private readonly selection = new BehaviorSubject(injectReturnPeriod() ?? {
    year: this.today.getFullYear(),
    month: this.today.getMonth() + 1
  });

  navigationPeriod() {
    return this.period();
  }

  readonly period = toSignal(this.selection, { requireSync: true });
  readonly months = craMonths;
  readonly statuses = craStatusLabels;
  readonly days = craDays;

  readonly guidance = {
    BROUILLON: ['Continuer mon CRA', 'Votre brouillon est enregistré. Complétez les dates restantes avant l’envoi.'],
    REJETE: ['Corriger mon CRA', 'Corrigez votre déclaration avant de la soumettre à nouveau.'],
    SOUMIS: ['Consulter mon CRA', 'Votre déclaration est en attente de validation.'],
    VALIDE: ['Consulter mon CRA', 'Votre déclaration a été validée.'],
    empty: ['Commencer mon CRA', 'Aucun CRA pour cette période. Ajoutez votre première déclaration.']
  };

  readonly future = computed(() => {
    const { year, month } = this.period();
    return year * 12 + month > this.today.getFullYear() * 12 + this.today.getMonth() + 1;
  });

  private resource<T>(request: Observable<T>) {
    return toSignal(request.pipe(catchError((error: HttpErrorResponse) => {
      if (error.status === 401) this.layout.logout(true);
      return of(null);
    })));
  }

  readonly projects = this.resource(this.service.assignedProjects());
  private readonly history = this.resource(this.service.history());
  readonly catalog = this.resource(this.service.catalog().pipe(
    map(({ projects, work, absences }) => ({
      names: new Map(projects.map(p => [p.id, p.name])),
      types: new Map([...work, ...absences].map(a => [a.id, a.type]))
    }))
  ));

  readonly team = this.resource(inject(HierarchyService).load().pipe(map(members => {
    const managerId = members.find(m => m.id === this.layout.user?.id)?.managerId;
    if (managerId == null) return null;
    const manager = members.find(m => m.id === managerId);
    const peers = members.filter(m => m.managerId === managerId && m.id !== this.layout.user?.id);
    return {
      manager,
      count: peers.length,
      peers: peers.slice(0, 4)
    };
  })));

  readonly trend = computed(() => {
    const history = this.history();
    if (!history) return history;
    const { year, month } = this.period();
    const end = (year - 1) * 12 + month - 1;
    const rows = [];
    for (let i = Math.max(0, end - 5); i <= end; i++) {
      const y = Math.floor(i / 12) + 1;
      const m = i % 12 + 1;
      const item = history.find(h => h.year === y && h.month === m);
      rows.push({ year: y, month: m, status: item?.status, days: item?.totalDeclaredDays });
    }
    return { rows, max: Math.max(...rows.map(row => row.days ?? 0)) || 1 };
  });

  readonly view = toSignal(this.selection.pipe(
    switchMap(({ year, month }) => this.service.read(year, month).pipe(
      map((cra: CraResponse) => ({ kind: 'ready' as const, cra })),
      catchError((error: HttpErrorResponse) => {
        if (error.status === 401) this.layout.logout(true);
        return of(error.status === 404 ? { kind: 'empty' as const } : { kind: 'error' as const });
      }),
      startWith({ kind: 'loading' as const })
    ))
  ), { requireSync: true });

  readonly totals = computed(() => {
    const view = this.view();
    const catalog = this.catalog();
    const dates = new Map<string, number>();
    const workByProject = new Map<number | null, number>();
    const totals = { work: 0, absence: 0, unknown: 0, total: 0 };
    if (view.kind === 'ready') {
      for (const { date, activityId, projectId, fraction } of view.cra.entries) {
        dates.set(date, (dates.get(date) ?? 0) + fraction);
        totals.total += fraction;
        const type = catalog?.types.get(activityId);
        if (type === 'TRAVAIL') {
          totals.work += fraction;
          workByProject.set(projectId, (workByProject.get(projectId) ?? 0) + fraction);
        } else if (type === 'ABSENCE') {
          totals.absence += fraction;
        } else {
          totals.unknown += fraction;
        }
      }
    }
    const partial = [...dates.values()].filter(value => value > 0 && value < 1).length;
    const projects = [...workByProject].map(([id, days]) => ({
      id, days, name: id === null ? 'Sans projet' : catalog?.names.get(id) ?? 'Projet n° ' + id
    })).sort((a, b) => b.days - a.days);
    return { ...totals, partial, projects };
  });

  changePeriod(field: 'year' | 'month', input: HTMLInputElement | HTMLSelectElement): void {
    const value = Number(input.value);
    const limit = field === 'month' ? 12 : 9999;
    if (!Number.isInteger(value) || value < 1 || value > limit) {
      input.value = String(this.period()[field]);
      return;
    }
    this.selection.next({ ...this.period(), [field]: value });
  }

  retry(): void {
    this.selection.next(this.period());
  }
}
