import { Component, computed, inject, signal } from '@angular/core';
import { EmployeeBalance, LeaveService, leaveError } from './leave.service';

@Component({
  selector: 'app-admin-balances',
  templateUrl: './admin-balances.html',
  styleUrls: ['../admin/admin-page.css', './leave.css', './leave-tables.css']
})
export class AdminBalances {
  private readonly api = inject(LeaveService);
  readonly year = signal(new Date().getFullYear());
  readonly rows = signal<EmployeeBalance[]>([]);
  readonly search = signal('');
  readonly filteredRows = computed(() => {
    const query = normalizeName(this.search()).trim();
    if (!query) return this.rows();
    const words = query.split(/\s+/);
    return this.rows().filter(row => {
      const name = normalizeName(row.firstName + ' ' + row.lastName);
      return words.every(word => name.includes(word));
    });
  });

  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal<number | null>(null);

  constructor() {
    this.load(this.year());
  }

  load(year: number) {
    this.year.set(year);
    this.rows.set([]);
    this.saved.set(null);
    this.error.set('');
    this.busy.set(true);
    this.api.balances(year).subscribe({
      next: rows => {
        this.rows.set(rows);
        this.busy.set(false);
      },
      error: error => {
        this.error.set(leaveError(error));
        this.busy.set(false);
      }
    });
  }

  save(userId: number, days: number) {
    this.saved.set(null);
    this.error.set('');
    this.busy.set(true);
    this.api.allocate(userId, this.year(), days).subscribe({
      next: balance => {
        this.rows.update(rows => rows.map(row => row.userId === userId ? { ...row, balance } : row));
        this.saved.set(userId);
        this.busy.set(false);
      },
      error: error => {
        this.error.set(leaveError(error));
        this.busy.set(false);
      }
    });
  }
}

function normalizeName(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}
