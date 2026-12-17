import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of, switchMap } from 'rxjs';
import { ManagerLayout } from '../manager/manager-layout';
import { LeaveService, leaveError, leaveTypes, statusLabels, type LeaveRequest } from './leave.service';

@Component({
  selector: 'app-team-leave',
  imports: [DatePipe],
  templateUrl: './team-leave.html',
  styleUrls: ['../admin/admin-page.css', './leave.css']
})
export class TeamLeave {
  private readonly api = inject(LeaveService);
  readonly types = leaveTypes;
  readonly labels = statusLabels;
  private readonly layout = inject(ManagerLayout);
  readonly queue = computed(() => this.layout.leaveQueue()?.items ?? []);
  readonly loading = computed(() => !this.layout.leaveQueue());
  readonly historyState = toSignal(this.layout.leaveChanges.pipe(
    switchMap(() => this.api.teamHistory().pipe(
      map(items => ({ items, error: '' })),
      catchError(error => of({ items: [], error: leaveError(error) }))
    ))
  ));
  private readonly selectedId = signal<number | null>(null);
  readonly selected = computed<LeaveRequest | null>(() => {
    const items = this.queue();
    return items.find(item => item.id === this.selectedId()) ?? items[0] ?? null;
  });
  readonly busy = signal(false);
  private readonly decisionError = signal('');
  readonly error = computed(() => this.layout.leaveQueue()?.error || this.decisionError());
  readonly reason = linkedSignal({ source: this.selected, computation: () => '' });

  select(item: LeaveRequest | null) {
    this.selectedId.set(item?.id ?? null);
    this.decisionError.set('');
  }

  decide(approve: boolean) {
    const item = this.selected();
    const reason = this.reason().trim();
    if (!item || this.busy() || (!approve && !reason)) return;
    this.busy.set(true);
    this.decisionError.set('');
    const action = approve ? this.api.approve(item.id) : this.api.reject(item.id, reason);
    action.subscribe({
      next: () => {
        this.select(null);
        this.layout.refreshLeaves();
        this.busy.set(false);
      },
      error: error => {
        this.decisionError.set(leaveError(error));
        this.busy.set(false);
      }
    });
  }
}
