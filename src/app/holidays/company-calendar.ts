import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize, Observable } from 'rxjs';
import { Admin } from '../admin/admin';
import { CompanyHolidayService, type CompanyHoliday } from './company-holiday.service';

const pad = (n: number) => String(n).padStart(2, '0');

@Component({
  selector: 'app-company-calendar',
  imports: [DatePipe, ReactiveFormsModule],
  templateUrl: './company-calendar.html',
  styleUrls: ['../admin/admin-page.css', './company-calendar.css']
})
export class CompanyCalendar {
  private readonly api = inject(CompanyHolidayService);
  private readonly layout = inject(Admin);
  private readonly destroyRef = inject(DestroyRef);
  private readonly now = new Date();
  readonly year = signal(this.now.getFullYear());
  readonly month = signal(this.now.getMonth() + 1);
  readonly today = this.year() + '-' + pad(this.month()) + '-' + pad(this.now.getDate());
  readonly monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  readonly dateLabel = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' });
  label(key: string, format: Intl.DateTimeFormat): string {
    return format.format(new Date(key + 'T00:00:00Z'));
  }

  readonly weekdays = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  readonly period = computed(() => String(this.year()).padStart(4, '0') + '-' + pad(this.month()) + '-01');
  readonly items = signal<CompanyHoliday[]>([]);
  readonly byDate = computed(() => new Map(this.items().map(item => [item.holidayDate, item])));
  readonly days = computed(() => {
    const first = new Date(this.period() + 'T00:00:00Z');
    const offset = (first.getUTCDay() + 6) % 7;
    first.setUTCMonth(first.getUTCMonth() + 1, 0);
    return Array.from({ length: first.getUTCDate() }, (_, i) => ({
      number: i + 1, key: this.period().slice(0, 8) + pad(i + 1), column: (offset + i) % 7 + 1
    }));
  });

  readonly selected = signal('');
  readonly current = computed(() => this.byDate().get(this.selected()));
  readonly removing = signal(false);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly busy = computed(() => this.loading() || this.saving());
  readonly loadError = signal('');
  readonly error = signal('');
  readonly notice = signal('');
  readonly form = inject(FormBuilder).nonNullable.group({
    holidayDate: ['', [Validators.required, Validators.pattern(/^\d{4}-\d{2}-\d{2}$/)]],
    name: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(150)]]
  });

  constructor() {
    this.load();
  }

  load(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.loadError.set('');
    this.items.set([]);
    this.api.getByYear(this.year()).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false))
    ).subscribe({
      next: items => {
        this.items.set(items);
        this.resetForm();
      },
      error: err => this.loadError.set(this.message(err))
    });
  }

  move(delta: number): void {
    const index = this.year() * 12 + this.month() - 1 + delta;
    const year = Math.floor(index / 12);
    if (this.busy() || year < 1 || year > 9999) return;
    this.select('');
    this.month.set(index % 12 + 1);
    if (year !== this.year()) {
      this.year.set(year);
      this.load();
    }
  }

  select(key: string, remove = false): void {
    if (this.busy()) return;
    this.notice.set('');
    this.selected.set(key);
    if (key) this.month.set(Number(key.slice(5, 7)));
    this.resetForm();
    this.removing.set(remove);
  }

  private resetForm(): void {
    this.removing.set(false);
    this.error.set('');
    this.form.reset({ holidayDate: this.selected(), name: this.current()?.name ?? '' });
  }

  save(): void {
    if (this.busy() || !this.selected() || this.removing() || this.loadError()) return;
    const { holidayDate, name } = this.form.getRawValue();
    this.form.controls.name.setValue(name.trim());
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const existing = this.current();
    const duplicate = this.byDate().get(holidayDate);
    if (duplicate && duplicate.id !== existing?.id) {
      this.error.set('Un jour férié existe déjà pour cette date.');
      return;
    }
    const input = this.form.getRawValue();
    this.persist(existing ? this.api.update(existing.id, input) : this.api.create(input),
      holidayDate, existing ? 'Jour férié modifié.' : 'Jour férié enregistré.');
  }

  confirmDelete(): void {
    const item = this.current();
    if (item && this.removing() && !this.busy()) {
      this.persist(this.api.delete(item.id), item.holidayDate, 'Jour férié supprimé.');
    }
  }

  private persist(request: Observable<unknown>, date: string, success: string): void {
    this.saving.set(true);
    this.notice.set('');
    this.error.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))).subscribe({
      next: () => {
        this.notice.set(success);
        this.selected.set(date);
        this.year.set(Number(date.slice(0, 4)));
        this.month.set(Number(date.slice(5, 7)));
        this.load();
      },
      error: err => this.error.set(this.message(err))
    });
  }

  private message(error: HttpErrorResponse): string {
    if (error.status === 401) {
      this.layout.logout(true);
      return 'Votre session a expiré.';
    }
    const detail = error.error?.detail ?? error.error?.message;
    if ([400, 409].includes(error.status) && typeof detail === 'string' && detail.length < 250 &&
        !/exception|trace|sql|java\.|\n|<|failed to|could not/i.test(detail)) return detail;
    switch (error.status) {
      case 0: return 'Impossible de contacter le serveur. Vérifiez votre connexion.';
      case 400: return 'Vérifiez la date et le nom du jour férié.';
      case 403: return 'Cette action est réservée aux administrateurs.';
      case 404: return 'Jour férié ou service de calendrier introuvable.';
      case 409: return 'Un jour férié existe déjà pour cette date.';
      default: return 'Opération impossible. Veuillez réessayer.';
    }
  }
}
