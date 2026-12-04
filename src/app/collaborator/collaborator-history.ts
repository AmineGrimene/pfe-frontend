import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink, type ParamMap } from '@angular/router';
import { catchError, combineLatest, map, of, startWith, Subject, switchMap, throwError } from 'rxjs';
import { CraPdfExport } from '../cra/cra-pdf-export';
import { CraService, type CatalogLabel, type CraResponse, type CraSummary } from '../cra/cra.service';
import { craDays, craMonths, craStatusLabels } from './collaborator-cra';
import { CollaboratorLayout } from './collaborator-layout';

type HistoryView =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'list'; items: CraSummary[] }
  | { kind: 'detail'; cra: CraResponse; projects: Map<number, string>; activities: Map<number, string> };

@Component({
  selector: 'app-collaborator-history',
  imports: [DatePipe, RouterLink, CraPdfExport],
  templateUrl: './collaborator-history.html',
  styleUrls: ['../admin/admin-page.css', './collaborator-pages.css']
})
export class CollaboratorHistory {
  private readonly service = inject(CraService);
  private readonly route = inject(ActivatedRoute);
  protected readonly layout = inject(CollaboratorLayout);
  private readonly refresh = new Subject<void>();

  readonly days = craDays;
  readonly statuses = craStatusLabels;
  readonly isDetail = this.route.snapshot.paramMap.has('year');
  readonly view = toSignal(combineLatest([this.route.paramMap, this.refresh.pipe(startWith(undefined))]).pipe(
    switchMap(([params]) => this.load(params).pipe(
      catchError((error: HttpErrorResponse) => {
        if (error.status === 401) this.layout.logout(true);
        return of<HistoryView>({
          kind: 'error',
          message: error.status === 404 && this.isDetail
            ? 'Aucun CRA pour cette période.'
            : 'Impossible de charger l’historique du CRA.'
        });
      }),
      startWith<HistoryView>({ kind: 'loading' })
    ))
  ), { initialValue: { kind: 'loading' } as HistoryView });

  retry(): void {
    this.refresh.next();
  }

  period(year: number, month: number): string {
    return `${craMonths[month - 1]} ${year}`;
  }

  private load(params: ParamMap) {
    if (!this.isDetail) {
      return this.service.history().pipe(map((items): HistoryView => ({
        kind: 'list',
        items: [...items].sort((a, b) => b.year - a.year || b.month - a.month)
      })));
    }

    const year = Number(params.get('year'));
    const month = Number(params.get('month'));
    if (!Number.isInteger(year) || year < 1 || year > 9999 ||
        !Number.isInteger(month) || month < 1 || month > 12) {
      return of<HistoryView>({ kind: 'error', message: 'La période demandée est invalide.' });
    }

    return this.service.read(year, month).pipe(
      switchMap(cra => this.service.catalog().pipe(
        map(({ projects, work, absences }): HistoryView => ({
          kind: 'detail',
          cra,
          projects: this.labels(projects),
          activities: this.labels([...work, ...absences])
        })),
        catchError((error: HttpErrorResponse) => error.status === 401
          ? throwError(() => error)
          : of<HistoryView>({ kind: 'detail', cra, projects: new Map(), activities: new Map() }))
      ))
    );
  }

  private labels(items: CatalogLabel[]): Map<number, string> {
    return new Map(items.map(({ id, name }) => [id, name]));
  }
}
