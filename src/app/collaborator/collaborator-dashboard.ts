import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { BehaviorSubject, catchError, map, of, startWith, switchMap } from 'rxjs';
import { CraService, type CraResponse } from '../cra/cra.service';
import { craDays, craMonths, craStatusLabels } from './collaborator-cra';
import { CollaboratorLayout } from './collaborator-layout';

@Component({
  selector: 'app-collaborator-dashboard',
  imports: [RouterLink],
  templateUrl: './collaborator-dashboard.html',
  styleUrls: ['../admin/admin-page.css', './collaborator-pages.css']
})
export class CollaboratorDashboard {
  private readonly service = inject(CraService);
  private readonly layout = inject(CollaboratorLayout);
  private readonly today = new Date();
  private readonly selection = new BehaviorSubject({
    year: this.today.getFullYear(),
    month: this.today.getMonth() + 1
  });

  readonly period = toSignal(this.selection, { requireSync: true });
  readonly months = craMonths;
  readonly statuses = craStatusLabels;
  readonly days = craDays;

  private readonly activityTypes = toSignal(this.service.catalog().pipe(
    map(({ work, absences }) => new Map([...work, ...absences].map(({ id, type }) => [id, type]))),
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401) this.layout.logout(true);
      return of(null);
    })
  ));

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
    const types = this.activityTypes();
    const totals = { work: 0, absence: 0, unknown: 0, total: 0 };
    if (view.kind !== 'ready') return totals;

    for (const entry of view.cra.entries) {
      const type = types?.get(entry.activityId);
      const category = type === 'TRAVAIL' ? 'work' : type === 'ABSENCE' ? 'absence' : 'unknown';
      totals[category] += entry.fraction;
      totals.total += entry.fraction;
    }
    return totals;
  });

  readonly catalogLoading = computed(() => this.activityTypes() === undefined);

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
