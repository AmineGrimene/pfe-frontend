import { injectReturnPeriod } from '../page-navigation';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, Injector, OnInit, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { catchError, distinctUntilChanged, EMPTY, finalize, map, merge, of, startWith, Subject, switchMap, takeUntil, tap, type Observable } from 'rxjs';
import { CompanyHolidayService } from '../holidays/company-holiday.service';
import { CollaboratorLayout } from '../collaborator/collaborator-layout';
import { ManagerLayout } from '../manager/manager-layout';
import { CraPdfExport } from './cra-pdf-export';
import type { CraSuggestion } from './cra.service';
import { CraService, type ActivityLabel, type ActivityType, type CatalogLabel, type CraEntry, type CraEntryInput, type CraResponse, type CraStatus } from './cra.service';

type CraView =
  | { kind: 'loading' | 'invalid' }
  | { kind: 'empty'; year: number; month: number }
  | { kind: 'ready'; cra: CraResponse }
  | { kind: 'error'; message: string };

@Component({
  selector: 'app-cra',
  imports: [DatePipe, ReactiveFormsModule, CraPdfExport],
  templateUrl: './cra.html',
  styleUrls: ['../admin/admin-dashboard.css', '../admin/admin-page.css', './cra.css', './cra-prefill.css']
})
export class Cra implements OnInit {
  private readonly service = inject(CraService);
  private readonly layout = inject(ManagerLayout, { optional: true }) ?? inject(CollaboratorLayout);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly today = new Date();
  private readonly returnPeriod = injectReturnPeriod();
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  private readonly refresh = new Subject<void>();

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
  readonly assignedProjectIds = computed(() => new Set(this.assignedProjects().map(project => project.id)));
  readonly projectsLoading = signal(false);
  readonly projectsError = signal('');
  readonly editor = signal<{ date: string; id: number | null } | null>(null);
  readonly deleteId = signal<number | null>(null);
  readonly submissionOpen = signal(false);
  readonly saving = signal(false);
  readonly actionError = signal('');
  readonly fractions = [0.25, 0.5, 0.75, 1];
  readonly suggestions = signal<(CraSuggestion & { selected: boolean })[]>([]);
  readonly selectedSuggestions = computed(() => this.suggestions().filter(row => row.selected));
  private readonly cancelGeneration = new Subject<void>();
  readonly prefillActive = computed(() => this.generating() || this.suggestions().length > 0);
  readonly suggestionsByDate = computed(() => {
    const days = new Map<string, (CraSuggestion & { selected: boolean; index: number })[]>();
    this.suggestions().forEach((row, index) => {
      const rows = days.get(row.date) ?? [];
      rows.push({ ...row, index });
      days.set(row.date, rows);
    });
    return days;
  });
  readonly generating = signal(false);
  readonly confirmingPrefill = signal(false);
  readonly prefillMessage = signal('');
  readonly prefillError = signal('');
  readonly prefillActivities = computed(() => [...this.activities().work, ...this.activities().absences]);

  needsProject(id: number): boolean {
    return this.activityTypes().get(id) === 'TRAVAIL';
  }

  readonly prefillIssue = computed(() => {
    const totals = new Map(this.calendar()?.days.map(day => [day.key, day.total]));
    const declared = new Set(this.calendar()?.days.flatMap(day =>
      day.entries.map(entry => [day.key, entry.activityId, entry.projectId].join('/'))));
    for (const row of this.selectedSuggestions()) {
      const date = row.date;
      if (!totals.has(date) || date > this.todayKey) return 'Date hors période ou future.';
      if (!this.activityTypes().has(row.activityId) || !this.fractions.includes(row.fraction)) {
        return 'Vérifiez l’activité et la fraction du ' + date + '.';
      }
      if (this.needsProject(row.activityId) && (!row.projectId || !this.assignedProjectIds().has(row.projectId))) {
        return 'Choisissez un projet affecté pour le ' + date + '.';
      }
      const key = [date, row.activityId, this.needsProject(row.activityId) ? row.projectId : null].join('/');
      if (declared.has(key)) return 'Activité en double le ' + date + '. Vérifiez le projet et les activités.';
      declared.add(key);
      const total = totals.get(date)! + row.fraction;
      if (total > 1) return 'Le total du ' + date + ' dépasse une journée, déclarations existantes comprises.';
      totals.set(date, total);
    }
    return '';
  });

  editSuggestion(index: number, change: Partial<Pick<CraSuggestion, 'activityId' | 'projectId' | 'fraction'>> & { selected?: boolean }): void {
    this.suggestions.update(rows => rows.map((row, i) => i === index ? { ...row, ...change } : row));
    this.prefillError.set('');
  }

  cancelPrefill(): void {
    this.cancelGeneration.next();
    this.suggestions.set([]);
    this.prefillError.set('');
    this.prefillMessage.set('');
    this.confirmingPrefill.set(false);
  }

  openPrefill(): void {
    const period = this.prefillPeriod();
    if (!period || this.saving() || this.prefillActive()) return;
    this.closeActions();
    this.cancelPrefill();
    this.display.set('calendar');
    this.generating.set(true);
    this.loadAssignedProjects();
    this.service.prefill(period.year, period.month).pipe(
      takeUntil(this.cancelGeneration), takeUntilDestroyed(this.destroyRef), finalize(() => this.generating.set(false))
    ).subscribe({
      next: result => {
        if (!Array.isArray(result?.suggestions)) {
          this.prefillError.set(result?.message || 'Réponse de préremplissage inattendue.');
          return;
        }
        if (!result.suggestions.length) {
          this.prefillMessage.set(result.message || 'Aucune suggestion disponible pour cette période.');
          return;
        }
        const dates = new Set(this.calendar()?.days.map(day => day.key));
        if (result.suggestions.some(row => !dates.has(row.date))) {
          this.prefillError.set('Les suggestions ne correspondent pas au mois affiché.');
          return;
        }
        this.suggestions.set(result.suggestions.map(row => ({ ...row, selected: true })));
        this.selectedDate.set(result.suggestions[0].date);
      },
      error: (error: HttpErrorResponse) => this.prefillError.set(error.error?.detail || error.error?.message ||
        'Impossible de générer les suggestions. Vérifiez votre connexion et réessayez.')
    });
  }

  savePrefill(): void {
    const period = this.prefillPeriod();
    if (!period || !this.confirmingPrefill() || this.saving()
      || this.prefillIssue() || !this.selectedSuggestions().length) return;
    const entries = this.selectedSuggestions().map(({ date, activityId, projectId, fraction, comment }) => ({
      date, activityId, projectId: this.needsProject(activityId) ? projectId : null, fraction, comment: comment ?? null
    }));
    this.saving.set(true);
    this.prefillError.set('');
    this.service.acceptPrefill(period.year, period.month, entries).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))
    ).subscribe({
      next: () => {
        this.cancelPrefill();
        this.selectedDate.set(entries[0].date);
        this.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.confirmingPrefill.set(false);
        this.prefillError.set(error.error?.detail || error.error?.message || this.mutationError(error, false));
      }
    });
  }
  readonly entryForm = this.fb.group({
    activityId: this.fb.control<number | null>(null, Validators.required),
    projectId: this.fb.control<number | null>(null),
    fraction: this.fb.control<number | null>(1, Validators.required),
    comment: this.fb.nonNullable.control('')
  });
  private readonly activityId = toSignal(this.entryForm.controls.activityId.valueChanges, { initialValue: null });
  readonly requiresProject = computed(() => this.activityTypes().get(this.activityId() ?? 0) === 'TRAVAIL');

  readonly period = this.fb.nonNullable.group({
    month: this.initialPeriodValue('month', 12, this.today.getMonth() + 1),
    year: [this.initialPeriodValue('year', 9999, this.today.getFullYear()), [
      Validators.required, Validators.min(1), Validators.max(9999), Validators.pattern(/^\d+$/)
    ]]
  });

  private readonly holidayApi = inject(CompanyHolidayService);
  readonly holidays = toSignal(this.period.controls.year.valueChanges.pipe(
    startWith(this.period.controls.year.value),
    map(year => this.period.controls.year.valid ? year : null),
    distinctUntilChanged(),
    switchMap(year => year === null ? of(undefined) : this.holidayApi.getByYear(year).pipe(
      map(items => new Map(items.map(item => [item.holidayDate, item.name]))),
      startWith(undefined),
      catchError(() => of(null))
    ))
  ));

  readonly view = toSignal(merge(this.period.valueChanges.pipe(tap(() => { this.cancelPrefill(); this.closeActions(); })), this.refresh).pipe(
    startWith(null),
    switchMap(() => {
      if (this.period.invalid) return of<CraView>({ kind: 'invalid' });

      const { year, month } = this.period.getRawValue();
      return this.service.read(year, month).pipe(
        map((cra): CraView => ({ kind: 'ready', cra })),
        tap(state => {
          if (this.brushMode() && state.kind === 'ready' && ['SOUMIS', 'VALIDE'].includes(state.cra.status)) {
            this.brushMode.set(false);
            this.clearDates();
          }
        }),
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

  readonly prefillPeriod = computed(() => {
    const state = this.view();
    if (state.kind === 'empty') return state;
    return state.kind === 'ready' && this.canEdit() ? state.cra : null;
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

  readonly brushMode = signal(false);
  readonly updating = signal(false);
  readonly grouped = computed(() => this.brushMode() || this.updating());
  readonly selectedEntryIds = signal(new Set<number>());
  readonly offerReload = signal(false);
  readonly choices = viewChild<ElementRef<HTMLElement>>('choices');
  readonly preview = signal(false);
  readonly dates = signal(new Set<string>());
  readonly batchNotice = signal('');
  readonly batchWarning = signal('');
  readonly feedback = signal('');
  readonly eraser = signal(false);
  readonly focusedDate = signal('');
  readonly fractionLabels = ['¼', '½', '¾', '1 j'];
  readonly values = toSignal(this.entryForm.valueChanges.pipe(tap(() => this.feedback.set(''))), { initialValue: this.entryForm.getRawValue() });

  readonly selectedProjectName = computed(() =>
    this.assignedProjects().find(project => project.id === this.values().projectId)?.name);

  private readonly injector = inject(Injector);
  private readonly firstCard = viewChild<ElementRef<HTMLButtonElement>>('activityCard');

  readonly activityGroups = computed(() => [
    { label: 'Travail', items: this.activities().work },
    { label: 'Absence', items: this.activities().absences }
  ]);

  readonly favorites = computed(() => {
    const { work, absences } = this.activities();
    // On ties, alternate the two catalogues while preserving their order.
    const available: ActivityLabel[] = [];
    for (let i = 0; i < Math.max(work.length, absences.length); i++) {
      if (work[i]) available.push(work[i]);
      if (absences[i]) available.push(absences[i]);
    }
    const counts = new Map<number, number>();
    const state = this.view();
    if (state.kind === 'ready') {
      for (const { activityId } of state.cra.entries) {
        counts.set(activityId, (counts.get(activityId) ?? 0) + 1);
      }
    }
    return available.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0)).slice(0, 3);
  });

  readonly cards = computed(() => {
    const favorites = this.favorites();
    const id = this.activityId();
    if (id === null || favorites.some(item => item.id === id)) return favorites;
    const selected = this.activityGroups().flatMap(group => group.items).find(item => item.id === id);
    return selected ? [...favorites.slice(0, 2), selected] : favorites;
  });

  chooseActivity(menu: HTMLSelectElement): void {
    if (!menu.value) return;
    this.entryForm.controls.activityId.setValue(Number(menu.value));
    menu.selectedIndex = 0;
    afterNextRender(() => {
      menu.parentElement?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
    }, { injector: this.injector });
  }

  activityIcon(activity: ActivityLabel): string {
    if (activity.type === 'ABSENCE') return 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 15h3';
    if (/test|qualité|recette/i.test(activity.name)) return 'M9 12l3 3 9-10 M20 12v8H4V4h11';
    if (/dévelop|develop|code|programmation/i.test(activity.name)) return 'M7 7l-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16';
    return 'M3 7h18v13H3z M8 7V4h8v3 M3 12h18 M10 12v2h4v-2';
  }

  readonly commentTooLong = computed(() => Array.from(this.values().comment ?? '').length > 1000);
  readonly brushReady = computed(() => {
    const { activityId, fraction } = this.values();
    return !!activityId && this.activityTypes().has(activityId) && this.fractions.includes(fraction ?? 0)
      && (!this.requiresProject() || !!this.selectedProjectName()) && !this.commentTooLong();
  });

  private conflict(day: { key: string; total: number; entries: CraEntry[] }): string {
    const { activityId, projectId } = this.values();
    const fraction = this.values().fraction ?? 1;
    if (day.key > this.todayKey) return 'Date future';
    if (!this.canAdd(day.key)) return 'CRA verrouillé';
    if (day.total >= 1) return 'Journée complète';
    if (day.total + fraction > 1) {
      return 'Reste ' + this.fraction.format(1 - day.total) + ' j';
    }
    const project = this.requiresProject() ? projectId : null;
    if (day.entries.some(entry => entry.activityId === activityId && entry.projectId === project)) {
      return 'Activité déjà déclarée' + (project ? ' sur ce projet' : '');
    }
    return '';
  }

  readonly dayConflicts = computed(() => {
    const reasons = new Map<string, string>();
    if (this.brushMode()) {
      for (const day of this.calendar()?.days ?? []) reasons.set(day.key, this.conflict(day));
    }
    return reasons;
  });

  readonly selection = computed(() => {
    const fraction = this.values().fraction ?? 1;
    const rows = (this.calendar()?.days ?? [])
      .filter(day => this.dates().has(day.key))
      .map(day => ({ day, error: this.dayConflicts().get(day.key) }));
    const conflicts = rows.filter(row => row.error);
    return { rows, conflicts, total: (rows.length - conflicts.length) * fraction };
  });

  readonly dateRanges = computed(() => {
    const ranges: { first: number; last: number }[] = [];
    for (const { day } of this.selection().rows) {
      const previous = ranges.at(-1);
      if (previous && previous.last + 1 === day.number) previous.last = day.number;
      else ranges.push({ first: day.number, last: day.number });
    }
    return ranges.map(({ first, last }) => first === last ? String(first) : first + '–' + last).join(', ');
  });

  startBrush(): void {
    this.closeActions();
    this.brushMode.set(true);
    this.focusedDate.set('');
    this.entryForm.reset({ fraction: 1 });
    afterNextRender(() => this.firstCard()?.nativeElement.focus(), { injector: this.injector });
    this.loadAssignedProjects();
  }

  clearDates(): void {
    this.endStroke();
    this.eraser.set(false);
    this.feedback.set('');
    this.dates.set(new Set());
    this.preview.set(false);
    this.actionError.set('');
  }

  private gesture?: {
    id: number; grid: HTMLElement; start: string; wasSelected: boolean; erase: boolean; moved: boolean;
    x: number; y: number; visited: Set<string>; refused: string[];
  };

  private paint(key: string, erase: boolean): string {
    if (!this.brushMode() || this.saving() || this.preview()) return '';
    const day = this.calendar()?.days.find(item => item.key === key);
    if (!day) return '';
    const selected = this.dates().has(key);
    if ((erase && !selected) || (!erase && selected)) return '';
    if (!erase) {
      if (!this.brushReady()) return 'Choisissez une activité et, si nécessaire, un projet.';
      const reason = this.conflict(day);
      if (reason) return day.number + ' · ' + reason;
    }
    const dates = new Set(this.dates());
    if (erase) dates.delete(key);
    else dates.add(key);
    this.dates.set(dates);
    this.actionError.set('');
    return '';
  }

  // Native clicks handle taps, keyboard activation and assistive technology.
  activateDay(event: MouseEvent, key: string): void {
    if (this.updating()) {
      const day = this.calendar()?.days.find(item => item.key === key);
      if (!day?.entries.length || this.preview() || this.saving() || !this.canEdit()) return;
      this.selectedDate.set(key);
      if (day.entries.length === 1) this.toggleEntry(day.entries[0]);
      else afterNextRender(() => this.choices()?.nativeElement.focus(), { injector: this.injector });
      return;
    }
    if (!this.brushMode()) return this.selectDay(key);
    if (this.gesture) return;
    // A captured mouse/pen stroke was already handled on the grid.
    if (event.detail && event instanceof PointerEvent && event.pointerType !== 'touch') return;
    this.feedback.set(this.paint(key, this.eraser() || this.dates().has(key)));
  }

  beginStroke(event: PointerEvent): void {
    if (!this.brushMode() || this.preview() || this.saving() || this.gesture ||
        event.pointerType === 'touch' || !event.isPrimary || event.button !== 0) return;
    const start = (event.target as Element).closest<HTMLElement>('[data-date]')?.dataset['date'];
    if (!start) return;
    const grid = event.currentTarget as HTMLElement;
    grid.setPointerCapture(event.pointerId);
    this.feedback.set('');
    this.gesture = {
      id: event.pointerId, grid, start, wasSelected: this.dates().has(start), erase: this.eraser(), moved: false,
      x: event.clientX, y: event.clientY, visited: new Set(), refused: []
    };
    this.visit(start);
  }

  private visit(key: string): void {
    const stroke = this.gesture;
    if (!stroke || stroke.visited.has(key)) return;
    stroke.visited.add(key);
    const reason = this.paint(key, stroke.erase);
    if (reason) stroke.refused.push(reason);
  }

  moveStroke(event: PointerEvent): void {
    const stroke = this.gesture;
    if (!stroke || stroke.id !== event.pointerId) return;
    const dx = event.clientX - stroke.x;
    const dy = event.clientY - stroke.y;
    // Sample between events so a fast swipe doesn't skip narrow cells.
    const steps = Math.ceil(Math.hypot(dx, dy) / 12);
    for (let i = 1; i <= steps; i++) {
      const hit = document.elementFromPoint(stroke.x + dx * i / steps, stroke.y + dy * i / steps);
      const cell = hit?.closest<HTMLElement>('[data-date]');
      if (!cell || !stroke.grid.contains(cell)) continue;
      const key = cell.dataset['date']!;
      if (key !== stroke.start) stroke.moved = true;
      this.visit(key);
    }
    stroke.x = event.clientX;
    stroke.y = event.clientY;
  }

  endStroke(event?: PointerEvent): void {
    const stroke = this.gesture;
    if (!stroke || (event && event.pointerId !== stroke.id)) return;
    if (event?.type === 'pointerup') {
      this.moveStroke(event);
      if (!stroke.moved && !stroke.erase && stroke.wasSelected) this.paint(stroke.start, true);
      const errors = stroke.refused;
      this.feedback.set(errors.length > 1 ? errors.length + ' dates indisponibles' : errors[0] ?? '');
    }
    this.gesture = undefined;
    if (stroke.grid.hasPointerCapture(stroke.id)) stroke.grid.releasePointerCapture(stroke.id);
  }

  navigateDays(event: KeyboardEvent): void {
    if (!this.brushMode()) return;
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const step = offsets[event.key];
    if (!step) return;
    event.preventDefault();
    const grid = event.currentTarget as HTMLElement;
    const days = Array.from(grid.querySelectorAll<HTMLButtonElement>('[data-date]'));
    const index = days.indexOf(event.target as HTMLButtonElement);
    days[index + step]?.focus();
  }

  removeConflicts(): void {
    this.feedback.set('');
    const dates = new Set(this.dates());
    for (const { day } of this.selection().conflicts) dates.delete(day.key);
    this.dates.set(dates);
    if (!dates.size) this.preview.set(false);
    this.actionError.set('');
  }

  startUpdate(): void {
    const state = this.view();
    if (!this.canEdit() || state.kind !== 'ready' || !state.cra.entries.length || this.saving()) return;
    this.closeActions();
    this.updating.set(true);
    this.entryForm.reset({ fraction: null });
    this.loadAssignedProjects();
  }

  clearEntries(): void {
    this.selectedEntryIds.set(new Set());
  }

  toggleEntry(entry: CraEntry): void {
    if (!this.updating() || !this.canEdit() || this.saving() || this.preview()) return;
    const ids = new Set(this.selectedEntryIds());
    if (!ids.delete(entry.id)) {
      for (const row of this.replacements().rows) {
        if (row.entry.date === entry.date) ids.delete(row.entry.id);
      }
      ids.add(entry.id);
    }
    this.selectedEntryIds.set(ids);
  }

  readonly replacements = computed(() => {
    const ids = this.selectedEntryIds();
    const { activityId, projectId, fraction, comment } = this.values();
    const project = this.requiresProject() ? projectId : null;
    const rows = (this.calendar()?.days ?? []).flatMap(day =>
      day.entries.filter(entry => ids.has(entry.id)).map(entry => {
        const duplicate = day.entries.some(other => other.id !== entry.id &&
          other.activityId === activityId && other.projectId === project);
        const overflow = fraction && day.total - entry.fraction + fraction > 1;
        const error = duplicate ? 'Activité déjà déclarée pour ce projet.'
          : overflow ? 'Le total dépasserait 1 jour.' : '';
        return { entry, error };
      })
    );
    const byDate = new Map(rows.map(row => [row.entry.date, row]));
    return {
      rows, byDate,
      blocked: !rows.length || rows.length !== ids.size || byDate.size !== rows.length || rows.some(row => row.error),
      before: rows.reduce((sum, row) => sum + row.entry.fraction, 0),
      after: rows.length * (fraction ?? 0),
      erased: comment?.trim() ? 0 : rows.filter(row => row.entry.comment?.trim()).length
    };
  });

  saveUpdate(details: HTMLElement, confirm = false): void {
    if (!this.updating() || !this.canEdit() || this.saving() || this.preview() !== confirm ||
        this.entryForm.invalid || this.replacements().blocked) return;
    this.actionError.set('');
    const fields = this.validatedFields();
    if (!fields) return;
    if (!confirm) {
      this.preview.set(true);
      afterNextRender(() => details.querySelector('h2')?.focus(), { injector: this.injector });
      return;
    }
    const { year, month } = this.period.getRawValue();
    const entryIds = this.replacements().rows.map(row => row.entry.id);
    this.saving.set(true);
    this.offerReload.set(false);
    this.service.updateBatch(year, month, { entryIds, ...fields }).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))
    ).subscribe({
      next: entries => {
        this.closeActions();
        this.batchNotice.set(entries.length === 1 ? '1 déclaration modifiée.' : entries.length + ' déclarations modifiées.');
        this.refresh.next();
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) return this.logout(true);
        this.preview.set(false);
        const uncertain = !error.status || error.status === 408 || error.status >= 500;
        this.offerReload.set(uncertain || error.status === 409 || error.status === 404);
        this.actionError.set(uncertain ? 'Résultat incertain. Actualisez le CRA avant de réessayer.'
          : error.error?.detail || this.mutationError(error, false));
      }
    });
  }

  saveBrush(details?: HTMLElement): void {
    if (!this.brushMode() || this.saving() || this.gesture || !this.dates().size) return;
    const { rows, conflicts } = this.selection();
    if (conflicts.length || rows.length !== this.dates().size) return;
    const fields = this.validatedFields();
    if (!fields) return;
    this.feedback.set('');
    this.actionError.set('');
    if (!this.preview()) {
      this.preview.set(true);
      afterNextRender(() => {
        details?.querySelector('h2')?.focus({ preventScroll: true });
        details?.scrollIntoView({ block: 'nearest' });
      }, { injector: this.injector });
      return;
    }
    const dates = rows.map(row => row.day.key);
    const { year, month } = this.period.getRawValue();
    this.saving.set(true);
    this.batchWarning.set('');
    this.service.createBatch(year, month, { dates, ...fields }).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))
    ).subscribe({
      next: () => {
        this.closeActions();
        this.batchNotice.set(dates.length === 1 ? 'Déclaration enregistrée.' : dates.length + ' déclarations enregistrées.');
        this.refresh.next();
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) return this.logout(true);
        if (error.status === 0 || error.status === 408 || error.status >= 500) {
          this.batchWarning.set((error.error?.detail || 'Enregistrement incertain.') +
            ' Vérifiez le CRA actualisé avant de réessayer.');
          this.preview.set(false);
          this.refresh.next();
          return;
        }
        this.actionError.set(error.error?.detail || error.error?.title || this.mutationError(error, false));
      }
    });
  }

  reload(): void {
    if (this.updating()) this.closeActions();
    this.refresh.next();
  }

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

  private readonly dayDetails = viewChild<ElementRef<HTMLElement>>('details');

  selectDay(date: string): void {
    if (this.suggestionsByDate().has(date)) {
      afterNextRender(() => this.dayDetails()?.nativeElement.scrollIntoView({ block: 'nearest' }),
        { injector: this.injector });
    }
    if (this.saving() || this.selectedDay()?.key === date) return;
    this.closeActions();
    this.selectedDate.set(date);
  }

  canAdd(date: string): boolean {
    return date <= this.todayKey && (this.view().kind === 'empty' || this.canEdit());
  }

  openEntry(entry?: CraEntry): void {
    const day = this.selectedDay();
    if (!day || (!entry && day.total >= 1)) return;
    const date = day.key;
    if (!this.canAdd(date) || this.saving() || this.catalogLoading() || this.catalogUnavailable()) return;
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
    this.updating.set(false);
    this.clearEntries();
    this.offerReload.set(false);
    this.brushMode.set(false);
    this.clearDates();
    this.batchNotice.set('');
    this.batchWarning.set('');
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

  private validatedFields(): Omit<CraEntryInput, 'date'> | undefined {
    const { activityId, projectId, fraction, comment } = this.entryForm.getRawValue();
    const type = activityId === null ? undefined : this.activityTypes().get(activityId);
    if (activityId === null || !type || fraction === null || !this.fractions.includes(fraction)) {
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

    return {
      activityId,
      projectId: type === 'ABSENCE' ? null : projectId,
      fraction,
      comment: comment.trim() || null
    };
  }

  saveEntry(): void {
    const editor = this.editor();
    const day = this.selectedDay();
    if (!editor || !day || day.key !== editor.date || !this.canAdd(editor.date) || this.saving()) return;
    const fields = this.validatedFields();
    if (!fields) return;
    const input: CraEntryInput = { date: editor.date, ...fields };
    const { activityId, fraction } = fields;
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

  protected logout(sessionExpired = false): void {
    this.layout.logout(sessionExpired);
  }

  navigationPeriod() {
    return this.period.valid ? this.period.getRawValue() : undefined;
  }

  private initialPeriodValue(key: 'year' | 'month', max: number, fallback: number): number {
    if (this.returnPeriod) return this.returnPeriod[key];
    if (this.layout instanceof ManagerLayout) return fallback;
    const value = Number(this.query.get(key));
    return Number.isInteger(value) && value >= 1 && value <= max ? value : fallback;
  }
}
