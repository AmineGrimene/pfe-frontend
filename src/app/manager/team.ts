import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of, startWith, switchMap, type Observable } from 'rxjs';
import { CraPdfExport } from '../cra/cra-pdf-export';
import type { ActivityType, CraResponse, CraStatus } from '../cra/cra.service';
import { ProjectAssignments } from '../project-assignments';
import { ManagerLayout } from './manager-layout';
import { ManagerService, type TeamCraSummary, type TeamMember } from './manager.service';

type TeamView =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'members'; members: TeamMember[] }
  | { kind: 'history'; member: TeamMember; cras: TeamCraSummary[] }
  | {
      kind: 'detail';
      member: TeamMember;
      cra: CraResponse;
      projects: Map<number, string>;
      activities: Map<number, { name: string; type: ActivityType }>;
    };

@Component({
  selector: 'app-team',
  imports: [ProjectAssignments, DatePipe, RouterLink, CraPdfExport],
  templateUrl: './team.html',
  styleUrls: ['../admin/admin-page.css', './team.css']
})
export class Team {
  private readonly api = inject(ManagerService);
  private readonly route = inject(ActivatedRoute);
  protected readonly layout = inject(ManagerLayout);
  private readonly monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  readonly target = signal<TeamMember | null>(null);
  readonly notice = signal('');
  readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  readonly fraction = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
  readonly statuses: Record<CraStatus, string> = {
    BROUILLON: 'Brouillon', SOUMIS: 'Soumis', REJETE: 'Rejeté', VALIDE: 'Validé'
  };

  readonly view = toSignal(this.route.paramMap.pipe(
    switchMap(params => this.load(params.get('userId'), params.get('year'), params.get('month')).pipe(
      catchError((error: HttpErrorResponse) => of<TeamView>({ kind: 'error', message: this.errorMessage(error) })),
      startWith<TeamView>({ kind: 'loading' })
    ))
  ), { initialValue: { kind: 'loading' } as TeamView });

  period(year: number, month: number): string {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, 1);
    return this.monthFormat.format(date);
  }

  private load(rawUserId: string | null, rawYear: string | null, rawMonth: string | null): Observable<TeamView> {
    const members = this.api.users();
    if (rawUserId === null) {
      return members.pipe(map(members => ({ kind: 'members', members })));
    }

    const userId = Number(rawUserId);
    const year = Number(rawYear);
    const month = Number(rawMonth);
    if (!this.isPositiveInteger(rawUserId) || (rawYear !== null &&
      (!this.isPositiveInteger(rawYear) || year > 9999 || !this.isPositiveInteger(rawMonth) || month > 12))) {
      return of({ kind: 'error', message: 'La ressource demandée est introuvable.' });
    }

    if (rawYear === null) {
      return forkJoin({ members, cras: this.api.history(userId) }).pipe(
        map(({ members, cras }) => ({
          kind: 'history',
          member: this.findMember(members, userId),
          cras: [...cras].sort((a, b) => b.year - a.year || b.month - a.month)
        }))
      );
    }

    return forkJoin({ members, cra: this.api.detail({ userId, year, month }), catalog: this.api.catalog() }).pipe(
      map(({ members, cra, catalog }) => ({
        kind: 'detail',
        member: this.findMember(members, userId),
        cra,
        projects: new Map(catalog.projects.map(({ id, name }) => [id, name])),
        activities: new Map<number, { name: string; type: ActivityType }>([
          ...catalog.work.map(({ id, name }) => [id, { name, type: 'TRAVAIL' }] as const),
          ...catalog.absences.map(({ id, name }) => [id, { name, type: 'ABSENCE' }] as const)
        ])
      }))
    );
  }

  private isPositiveInteger(value: string | null): boolean {
    const number = Number(value);
    return value !== null && /^[0-9]+$/.test(value) && Number.isSafeInteger(number) && number > 0;
  }

  private findMember(members: TeamMember[], userId: number): TeamMember {
    const member = members.find(member => member.id === userId);
    if (!member) throw new HttpErrorResponse({ status: 404 });
    return member;
  }

  private errorMessage(error: HttpErrorResponse): string {
    switch (error.status) {
      case 401:
        this.layout.logout(true);
        return 'Votre session a expiré.';
      case 403: return 'Vous n’avez pas accès à cette ressource.';
      case 404: return 'La ressource demandée est introuvable.';
      case 0: return 'Impossible de joindre le serveur.';
      default: return 'Impossible de charger le suivi de l’équipe.';
    }
  }
}
