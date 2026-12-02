import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, EMPTY, finalize, map, merge, of, startWith, Subject, switchMap, tap, timer, type Observable } from 'rxjs';
import { AuthService } from '../auth.service';
import { ManagerLayout } from '../manager/manager-layout';
import { CraService, type ActivityLabel, type ActivityType, type CatalogLabel, type CraEntry, type CraEntryInput, type CraResponse, type CraStatus } from './cra.service';

type CraView =
  | { kind: 'loading' | 'invalid' }
  | { kind: 'empty'; year: number; month: number }
  | { kind: 'ready'; cra: CraResponse }
  | { kind: 'error'; message: string };

@Component({
  selector: 'app-cra',
  imports: [DatePipe, NgTemplateOutlet, ReactiveFormsModule, RouterLink],
  templateUrl: './cra.html',
  styleUrls: ['../admin/admin-dashboard.css', '../admin/admin-page.css', './cra.css']
})
export class Cra implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly service = inject(CraService);
  private readonly router = inject(Router);
  private readonly managerLayout = inject(ManagerLayout, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly today = new Date();
  private readonly refresh = new Subject<void>();

  readonly user = this.auth.currentUser;
  readonly isManager = this.user?.role === 'MANAGER';
  readonly initials = `${this.user?.firstName.charAt(0) ?? ''}${this.user?.lastName.charAt(0) ?? ''}`;
  readonly navigationOpen = signal(false);
  readonly display = signal<'calendar' | 'list'>('calendar');
  readonly selectedDate = signal('');
  readonly weekdays = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  readonly months = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août',
    'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  readonly statuses: Record<CraStatus, string> = {
    BROUILLON: 'Brouillon', SOUMIS: 'Soumis', REJETE: 'Rejeté', VALIDE: 'Validé'
  };
  readonly fraction = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2 });
  private readonly dayLabel = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: 'UTC' });
  private readonly activityTypes = signal(new Map<number, ActivityType>());
  readonly projectNames = signal(new Map<number, string>());
  readonly activityNames = signal(new Map<number, string>());
  readonly catalogLoading = signal(true);
  readonly catalogUnavailable = signal(false);
  readonly activities = signal<{ work: ActivityLabel[]; absences: ActivityLabel[] }>({ work: [], absences: [] });
  readonly assignedProjects = signal<CatalogLabel[]>([]);
  readonly projectsLoading = signal(false);
  readonly projectsError = signal('');
  readonly editor = signal<{ date: string; id: number | null } | null>(null);
  readonly deleteId = signal<number | null>(null);
  readonly submissionOpen = signal(false);
  readonly saving = signal(false);
  readonly actionError = signal('');
  readonly fractions = [0.25, 0.5, 0.75, 1];
  readonly entryForm = this.fb.group({
    activityId: this.fb.control<number | null>(null, Validators.required),
    projectId: this.fb.control<number | null>(null),
    fraction: this.fb.nonNullable.control(1),
    comment: this.fb.nonNullable.control('')
  });
  private readonly activityId = toSignal(this.entryForm.controls.activityId.valueChanges, { initialValue: null });
  readonly requiresProject = computed(() => this.activityTypes().get(this.activityId() ?? 0) === 'TRAVAIL');

  readonly period = this.fb.nonNullable.group({
    month: this.today.getMonth() + 1,
    year: [this.today.getFullYear(), [
      Validators.required, Validators.min(1), Validators.max(9999), Validators.pattern(/^\d+$/)
    ]]
  });

  readonly view = toSignal(merge(this.period.valueChanges.pipe(tap(() => this.closeActions())), this.refresh).pipe(
    startWith(null),
    switchMap(() => {
      if (this.period.invalid) return of<CraView>({ kind: 'invalid' });

      const { year, month } = this.period.getRawValue();
      return this.service.read(year, month).pipe(
        map((cra): CraView => ({ kind: 'ready', cra })),
        startWith<CraView>({ kind: 'loading' }),
        catchError((error: HttpErrorResponse) => {
          if (error.status === 401) {
            this.logout(true);
            return EMPTY;
          }
          if (error.status === 404) return of<CraView>({ kind: 'empty', year, month });

          return of<CraView>({
            kind: 'error',
            message: error.status === 0
              ? 'Impossible de joindre le serveur. Vérifiez votre connexion.'
              : 'Impossible de charger le CRA pour cette période. Réessayez dans un instant.'
          });
        })
      );
    })
  ), { initialValue: { kind: 'loading' } as CraView });

  readonly canEdit = computed(() => {
    const state = this.view();
    return state.kind === 'ready' && (state.cra.status === 'BROUILLON' || state.cra.status === 'REJETE');
  });

  readonly calendar = computed(() => {
    const state = this.view();
    if (state.kind !== 'ready' && state.kind !== 'empty') return null;

    const { year, month } = state.kind === 'ready' ? state.cra : state;
    const entries = state.kind === 'ready' ? state.cra.entries : [];
    const types = this.activityTypes();
    const totals = { work: 0, absence: 0, unknown: 0, total: 0 };
    const byDate = new Map<string, { entries: CraEntry[]; work: number; absence: number; unknown: number; total: number }>();

    for (const entry of entries) {
      const day = byDate.get(entry.date) ?? { entries: [], work: 0, absence: 0, unknown: 0, total: 0 };
      const type = types.get(entry.activityId);
      const category = type === 'TRAVAIL' ? 'work' : type === 'ABSENCE' ? 'absence' : 'unknown';
      day.entries.push(entry);
      day[category] += entry.fraction;
      day.total += entry.fraction;
      totals[category] += entry.fraction;
      totals.total += entry.fraction;
      byDate.set(entry.date, day);
    }

    const date = new Date(0);
    date.setUTCFullYear(year, month, 0);
    const days = Array.from({ length: date.getUTCDate() }, (_, index) => {
      const number = index + 1;
      date.setUTCFullYear(year, month - 1, number);
      const key = date.toISOString().slice(0, 10);
      const column = (date.getUTCDay() + 6) % 7 + 1;
      const day = byDate.get(key) ?? { entries: [], work: 0, absence: 0, unknown: 0, total: 0 };
      return { ...day, key, number, column, label: this.dayLabel.format(date) };
    });

    return { days, totals };
  });

  readonly selectedDay = computed(() => {
    const days = this.calendar()?.days;
    return days?.find(day => day.key === this.selectedDate())
      ?? days?.find(day => day.key === this.todayKey)
      ?? days?.[0];
  });

  private get todayKey(): string {
    const today = new Date();
    return `${String(today.getFullYear()).padStart(4, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  }

  moveMonth(offset: number): void {
    if (this.period.invalid || this.saving()) return;
    const { year, month } = this.period.getRawValue();
    const index = (year - 1) * 12 + month - 1 + offset;
    if (index < 0 || index >= 9999 * 12) return;
    this.period.setValue({ year: Math.floor(index / 12) + 1, month: index % 12 + 1 });
  }

  selectDay(date: string): void {
    if (this.saving() || this.selectedDay()?.key === date) return;
    this.closeActions();
    this.selectedDate.set(date);
  }

  canAdd(date: string): boolean {
    return date <= this.todayKey && (this.view().kind === 'empty' || this.canEdit());
  }

  openEntry(entry?: CraEntry): void {
    const date = this.selectedDay()?.key;
    if (!date || !this.canAdd(date) || this.saving() || this.catalogLoading() || this.catalogUnavailable()) return;
    this.closeActions();
    this.editor.set({ date, id: entry?.id ?? null });
    this.entryForm.reset({
      activityId: entry && this.activityTypes().has(entry.activityId) ? entry.activityId : null,
      projectId: entry?.projectId ?? null,
      fraction: entry?.fraction ?? 1,
      comment: entry?.comment ?? ''
    });
    this.loadAssignedProjects();
  }

  closeActions(): void {
    this.editor.set(null);
    this.deleteId.set(null);
    this.submissionOpen.set(false);
    this.actionError.set('');
  }

  canSubmit(): boolean {
    const state = this.view();
    const lastDay = this.calendar()?.days.at(-1);
    return state.kind === 'ready' && this.canEdit() && state.cra.entries.length > 0
      && !!lastDay && lastDay.key <= this.todayKey;
  }

  openSubmission(): void {
    if (!this.canSubmit() || this.saving() || this.editor() || this.deleteId() !== null) return;
    this.closeActions();
    this.submissionOpen.set(true);
  }

  submitCra(): void {
    const state = this.view();
    if (state.kind !== 'ready' || !this.submissionOpen() || !this.canSubmit() || this.saving()) return;
    const { year, month } = state.cra;
    this.runMutation(this.service.submit(year, month), this.selectedDay()?.key, true);
  }

  saveEntry(): void {
    const editor = this.editor();
    const day = this.selectedDay();
    if (!editor || !day || day.key !== editor.date || !this.canAdd(editor.date) || this.saving()) return;
    const { activityId, projectId, fraction, comment } = this.entryForm.getRawValue();
    const type = activityId === null ? undefined : this.activityTypes().get(activityId);
    if (activityId === null || !type || !this.fractions.includes(fraction)) {
      this.actionError.set('Sélectionnez une activité et une fraction de journée.');
      return;
    }
    if (type === 'TRAVAIL' && (this.projectsLoading() || this.projectsError()
      || !this.assignedProjects().some(project => project.id === projectId))) {
      this.actionError.set('Sélectionnez un projet actif qui vous est affecté.');
      return;
    }
    if (Array.from(comment).length > 1000) {
      this.actionError.set('Le commentaire est limité à 1 000 caractères.');
      return;
    }

    const input: CraEntryInput = {
      date: editor.date,
      activityId,
      projectId: type === 'ABSENCE' ? null : projectId,
      fraction,
      comment: comment.trim() || null
    };
    const otherEntries = day.entries.filter(entry => entry.id !== editor.id);
    if (otherEntries.some(entry => entry.activityId === activityId && entry.projectId === input.projectId)) {
      this.actionError.set('Cette activité est déjà déclarée pour ce jour et ce projet.');
      return;
    }
    if (otherEntries.reduce((total, entry) => total + entry.fraction, fraction) > 1) {
      this.actionError.set('Le total des déclarations de cette journée dépasserait 1,00 j.');
      return;
    }

    const { year, month } = this.period.getRawValue();
    const request = editor.id === null ? this.service.createEntry(year, month, input)
      : this.service.updateEntry(year, month, editor.id, input);
    this.runMutation(request, editor.date);
  }

  confirmDelete(entry: CraEntry): void {
    if (!this.canEdit() || this.saving()) return;
    this.closeActions();
    this.deleteId.set(entry.id);
  }

  deleteEntry(entry: CraEntry): void {
    if (!this.canEdit() || this.saving() || this.deleteId() !== entry.id || this.selectedDay()?.key !== entry.date) return;
    const { year, month } = this.period.getRawValue();
    this.runMutation(this.service.deleteEntry(year, month, entry.id), entry.date);
  }

  private runMutation(request: Observable<unknown>, date: string | undefined, submission = false): void {
    this.saving.set(true);
    this.actionError.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))).subscribe({
      next: () => {
        if (date) this.selectedDate.set(date);
        this.closeActions();
        this.refresh.next();
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) this.logout(true);
        else this.actionError.set(this.mutationError(error, submission));
      }
    });
  }

  loadAssignedProjects(): void {
    if (this.projectsLoading()) return;
    this.projectsLoading.set(true);
    this.projectsError.set('');
    this.assignedProjects.set([]);
    this.service.assignedProjects().pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => this.projectsLoading.set(false))
    ).subscribe({
      next: projects => this.assignedProjects.set(projects),
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) this.logout(true);
        else this.projectsError.set('Impossible de charger vos projets affectés.');
      }
    });
  }

  private mutationError(error: HttpErrorResponse, submission: boolean): string {
    switch (error.status) {
      case 0: return 'Impossible de joindre le serveur. Vérifiez votre connexion.';
      case 400: return submission ? 'Demande de soumission invalide. Vérifiez la période sélectionnée.'
        : 'Déclaration invalide. Vérifiez la date, l’activité, le projet et la fraction.';
      case 403: return submission ? 'Vous n’avez pas l’autorisation de soumettre ce CRA.'
        : 'Vous n’avez pas l’autorisation de modifier ce CRA.';
      case 404: return submission ? 'Le CRA à soumettre est introuvable.'
        : 'Le CRA, la déclaration, le projet ou l’activité est introuvable.';
      case 409: return submission ? 'Soumission refusée. Le CRA doit être modifiable, contenir une déclaration et être arrivé au dernier jour du mois ou au-delà. Un manager direct actif est également requis.'
        : 'Opération refusée. Vérifiez le statut du CRA, les doublons, les affectations et le plafond d’une journée.';
      default: return 'Impossible d’enregistrer cette opération. Réessayez dans un instant.';
    }
  }

  activityName(id: number): string {
    return this.activityNames().get(id) ?? (this.catalogLoading() ? '…' : `Activité n° ${id}`);
  }

  projectName(id: number | null): string {
    if (id === null) return '—';
    return this.projectNames().get(id) ?? (this.catalogLoading() ? '…' : `Projet n° ${id}`);
  }

  ngOnInit(): void {
    if (!this.managerLayout) {
      timer(new Date(this.auth.expiresAt)).pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe(() => this.logout(true));
    }

    this.service.catalog().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ projects, work, absences }) => {
        this.activities.set({ work, absences });
        this.projectNames.set(new Map(projects.map(({ id, name }) => [id, name])));
        this.activityNames.set(new Map([...work, ...absences].map(({ id, name }) => [id, name])));
        this.activityTypes.set(new Map([...work, ...absences].map(({ id, type }) => [id, type])));
        this.catalogLoading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) {
          this.logout(true);
          return;
        }
        this.catalogUnavailable.set(true);
        this.catalogLoading.set(false);
      }
    });
  }

  logout(sessionExpired = false): void {
    if (this.managerLayout) {
      this.managerLayout.logout(sessionExpired);
      return;
    }
    this.auth.logout();
    void this.router.navigate(['/login'], { replaceUrl: true, state: { sessionExpired } });
  }
}
