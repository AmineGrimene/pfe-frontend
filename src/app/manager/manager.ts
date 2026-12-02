import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, finalize, map, of, startWith, Subject, switchMap, timer } from 'rxjs';
import { AuthService } from '../auth.service';
import type { CraStatus } from '../cra/cra.service';
import { ManagerService, type SubmittedCra } from './manager.service';

@Component({
  selector: 'app-manager',
  imports: [DatePipe, RouterLink],
  templateUrl: './manager.html',
  styleUrls: ['../admin/admin-dashboard.css', '../admin/admin-page.css', './manager.css']
})
export class Manager implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ManagerService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly queueRefresh = new Subject<void>();
  private readonly detailSelection = new Subject<SubmittedCra>();
  private readonly monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

  readonly user = this.auth.currentUser;
  readonly initials = `${this.user?.firstName.charAt(0) ?? ''}${this.user?.lastName.charAt(0) ?? ''}`;
  readonly navigationOpen = signal(false);
  readonly selected = signal<SubmittedCra | null>(null);
  readonly decision = signal<'validate' | 'reject' | null>(null);
  readonly deciding = signal(false);
  readonly decisionError = signal('');
  readonly refreshRequired = signal(false);
  readonly success = signal('');
  readonly projects = signal(new Map<number, string>());
  readonly activities = signal(new Map<number, string>());
  readonly fraction = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2 });
  readonly statuses: Record<CraStatus, string> = {
    BROUILLON: 'Brouillon', SOUMIS: 'Soumis', REJETE: 'Rejeté', VALIDE: 'Validé'
  };

  readonly queue = toSignal(this.queueRefresh.pipe(
    startWith(undefined),
    switchMap(() => this.api.submitted().pipe(
      map(items => ({ items } as const)),
      catchError((error: HttpErrorResponse) => of({ error: this.readError(error, 'la file des CRA') } as const)),
      startWith(null)
    ))
  ));

  readonly detail = toSignal(this.detailSelection.pipe(
    switchMap(item => this.api.detail(item).pipe(
      map(cra => ({ cra } as const)),
      catchError((error: HttpErrorResponse) => of({ error: this.readError(error, 'le détail du CRA') } as const)),
      startWith(null)
    ))
  ));

  ngOnInit(): void {
    timer(new Date(this.auth.expiresAt)).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.logout(true));
    this.api.catalog().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ projects, work, absences }) => {
        this.projects.set(new Map(projects.map(({ id, name }) => [id, name])));
        this.activities.set(new Map([...work, ...absences].map(({ id, name }) => [id, name])));
      },
      error: () => this.logout(true)
    });
  }

  period(year: number, month: number): string {
    return this.monthFormat.format(new Date(year, month - 1, 1));
  }

  retryQueue(): void {
    this.queueRefresh.next();
  }

  select(item: SubmittedCra): void {
    if (this.deciding()) return;
    this.cancelDecision();
    this.refreshRequired.set(false);
    this.selected.set(item);
    this.detailSelection.next(item);
  }

  openDecision(decision: 'validate' | 'reject'): void {
    this.decisionError.set('');
    this.success.set('');
    this.decision.set(decision);
  }

  cancelDecision(): void {
    this.decision.set(null);
    this.decisionError.set('');
  }

  refreshAfterConflict(item: SubmittedCra): void {
    this.retryQueue();
    this.select(item);
  }

  decide(reason = ''): void {
    const item = this.selected();
    const detail = this.detail();
    const decision = this.decision();
    if (!item || !detail || !('cra' in detail) || detail.cra.status !== 'SOUMIS'
      || !decision || this.deciding() || this.refreshRequired()) return;

    const trimmed = reason.trim();
    if (decision === 'reject' && (!trimmed || Array.from(trimmed).length > 1000)) {
      this.decisionError.set('Saisissez un motif de rejet de 1 à 1 000 caractères.');
      return;
    }

    this.deciding.set(true);
    this.decisionError.set('');
    const request = decision === 'validate' ? this.api.validate(item) : this.api.reject(item, trimmed);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.deciding.set(false))).subscribe({
      next: () => {
        this.cancelDecision();
        this.selected.set(null);
        this.success.set(`Le CRA de ${item.firstName} ${item.lastName} (${this.period(item.year, item.month)}) a été ${decision === 'validate' ? 'validé' : 'rejeté'}.`);
        this.retryQueue();
      },
      error: (error: HttpErrorResponse) => this.handleDecisionError(error)
    });
  }

  private handleDecisionError(error: HttpErrorResponse): void {
    switch (error.status) {
      case 400: this.decisionError.set('La demande est invalide. Pour un rejet, vérifiez le motif saisi.'); break;
      case 401: this.logout(true); break;
      case 403: this.decisionError.set('Vous n’êtes pas autorisé à traiter ce CRA.'); break;
      case 404: this.decisionError.set('Ce CRA est introuvable. Actualisez la file.'); this.refreshRequired.set(true); break;
      case 409: this.decisionError.set('Le CRA ne peut plus être traité dans son état actuel. Actualisez les données.'); this.refreshRequired.set(true); break;
      case 0: this.decisionError.set('Impossible de joindre le serveur. Vérifiez votre connexion.'); break;
      default: this.decisionError.set('Impossible d’enregistrer la décision. Réessayez dans un instant.');
    }
  }

  logout(expired = false): void {
    this.auth.logout();
    void this.router.navigate(['/login'], { replaceUrl: true, state: { sessionExpired: expired } });
  }

  private readError(error: HttpErrorResponse, target: string): string {
    switch (error.status) {
      case 401:
        this.logout(true);
        return 'Votre session a expiré.';
      case 403: return `Vous n’avez pas accès à ${target === 'la file des CRA' ? 'cette file' : 'ce CRA'}.`;
      case 404: return 'La ressource demandée est introuvable.';
      case 0: return 'Impossible de joindre le serveur. Vérifiez votre connexion.';
      default: return `Impossible de charger ${target}.`;
    }
  }
}
