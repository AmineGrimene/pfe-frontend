import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { catchError, finalize, map, of, startWith, Subject, switchMap } from 'rxjs';
import type { CraStatus } from '../cra/cra.service';
import { ManagerLayout } from './manager-layout';
import { ManagerService, type SubmittedCra } from './manager.service';

@Component({
  selector: 'app-manager',
  imports: [DatePipe],
  templateUrl: './manager.html',
  styleUrls: ['../admin/admin-dashboard.css', '../admin/admin-page.css', './manager.css']
})
export class Manager implements OnInit {
  private readonly api = inject(ManagerService);
  private readonly layout = inject(ManagerLayout);
  private readonly destroyRef = inject(DestroyRef);
  private readonly detailSelection = new Subject<SubmittedCra | null>();
  private retryId?: number;
  private readonly monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

  readonly selected = signal<SubmittedCra | null>(null);
  readonly decision = signal<'validate' | 'reject' | null>(null);
  readonly deciding = signal(false);
  readonly decisionError = signal('');
  readonly conflict = signal('');
  readonly success = signal('');
  readonly projects = signal(new Map<number, string>());
  readonly activities = signal(new Map<number, string>());
  readonly fraction = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2 });
  readonly statuses: Record<CraStatus, string> = {
    BROUILLON: 'Brouillon', SOUMIS: 'Soumis', REJETE: 'Rejeté', VALIDE: 'Validé'
  };

  readonly queue = this.layout.submittedQueue;

  readonly detail = toSignal(this.detailSelection.pipe(
    switchMap(item => !item ? of(null) : this.api.detail(item).pipe(
      map(cra => cra.id === item.id ? { cra } as const : { error: 'Ce détail ne correspond pas au CRA sélectionné.' } as const),
      catchError((error: HttpErrorResponse) => of({ error: this.readError(error, 'le détail du CRA') } as const)),
      startWith(null)
    ))
  ));

  readonly canDecide = computed(() => {
    const queue = this.queue();
    const item = this.selected();
    const detail = this.detail();
    return !!queue && 'items' in queue && !!item && queue.items.some(row => row.id === item.id)
      && !!detail && 'cra' in detail && detail.cra?.id === item.id && detail.cra.status === 'SOUMIS'
      && !this.deciding();
  });

  constructor() {
    effect(() => {
      const queue = this.queue();
      if (!queue || !('items' in queue) || this.deciding()) return;
      untracked(() => {
        const current = this.selected();
        if (current && queue.items.some(item => item.id === current.id)) return;
        const next = queue.items.find(item => item.id === this.retryId) ?? queue.items[0];
        this.retryId = undefined;
        if (next) this.select(next);
        else this.clearSelection();
      });
    });
  }

  ngOnInit(): void {
    this.api.catalog().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ projects, work, absences }) => {
        this.projects.set(new Map(projects.map(({ id, name }) => [id, name])));
        this.activities.set(new Map([...work, ...absences].map(({ id, name }) => [id, name])));
      },
      error: () => this.layout.logout(true)
    });
  }

  period(year: number, month: number): string {
    return this.monthFormat.format(new Date(year, month - 1, 1));
  }

  retryQueue(): void {
    this.layout.refreshSubmitted();
  }

  select(item: SubmittedCra): void {
    if (this.deciding()) return;
    this.cancelDecision();
    this.selected.set(item);
    this.detailSelection.next(item);
  }

  openDecision(decision: 'validate' | 'reject'): void {
    if (!this.canDecide()) return;
    this.conflict.set('');
    this.decisionError.set('');
    this.success.set('');
    this.decision.set(decision);
  }

  cancelDecision(): void {
    this.decision.set(null);
    this.decisionError.set('');
  }

  private clearSelection(): void {
    this.cancelDecision();
    this.selected.set(null);
    this.detailSelection.next(null);
  }

  decide(reason = ''): void {
    const item = this.selected();
    const decision = this.decision();
    if (!item || !decision || !this.canDecide()) return;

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
        this.clearSelection();
        this.success.set(`Le CRA de ${item.firstName} ${item.lastName} (${this.period(item.year, item.month)}) a été ${decision === 'validate' ? 'validé' : 'rejeté'}.`);
        this.retryQueue();
      },
      error: (error: HttpErrorResponse) => this.handleDecisionError(error)
    });
  }

  private handleDecisionError(error: HttpErrorResponse): void {
    switch (error.status) {
      case 400: this.decisionError.set('La demande est invalide. Pour un rejet, vérifiez le motif saisi.'); break;
      case 401: this.layout.logout(true); break;
      case 403: this.decisionError.set('Vous n’êtes pas autorisé à traiter ce CRA.'); break;
      case 404:
      case 409:
        this.conflict.set('Décision refusée. Le CRA a changé ou a disparu. Vérifiez la liste actualisée.');
        this.retryId = this.selected()?.id;
        this.clearSelection();
        this.retryQueue();
        break;
      case 0: this.decisionError.set('Impossible de joindre le serveur. Vérifiez votre connexion.'); break;
      default: this.decisionError.set('Impossible d’enregistrer la décision. Réessayez dans un instant.');
    }
  }

  private readError(error: HttpErrorResponse, target: string): string {
    switch (error.status) {
      case 401:
        this.layout.logout(true);
        return 'Votre session a expiré.';
      case 403: return `Vous n’avez pas accès à ${target === 'la file des CRA' ? 'cette file' : 'ce CRA'}.`;
      case 404: return 'La ressource demandée est introuvable.';
      case 0: return 'Impossible de joindre le serveur. Vérifiez votre connexion.';
      default: return `Impossible de charger ${target}.`;
    }
  }
}
