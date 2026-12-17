import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { LeaveService, LeaveInput, LeaveRequest, PersonalLeaves, leaveError, leaveTypes, statusLabels } from './leave.service';

@Component({
  selector: 'app-my-leave',
  imports: [ReactiveFormsModule, DatePipe],
  templateUrl: './my-leave.html',
  styleUrls: ['../admin/admin-page.css', './leave.css', './leave-tables.css']
})
export class MyLeave {
  readonly types = leaveTypes;
  readonly labels = statusLabels;
  private readonly api = inject(LeaveService);
  readonly options = Object.keys(leaveTypes) as LeaveInput['leaveType'][];
  readonly year = new Date().getFullYear();
  readonly data = signal<PersonalLeaves | null>(null);
  readonly expanded = signal<number | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');

  private readonly fb = inject(FormBuilder).nonNullable;
  readonly form = this.fb.group({
    leaveType: this.fb.control<LeaveInput['leaveType'] | ''>('', Validators.required),
    startDate: ['', Validators.required],
    endDate: ['', Validators.required],
    durationType: this.fb.control<LeaveInput['durationType']>('JOURNEE_COMPLETE'),
    comment: ['', Validators.maxLength(500)]
  }, {
    validators: group => {
      const { startDate, endDate } = group.value;
      return startDate && endDate && endDate < startDate ? { dateOrder: true } : null;
    }
  });
  readonly fields = this.form.controls;

  constructor() {
    this.load();
  }

  private load() {
    this.busy.set(true);
    this.api.mine(this.year).subscribe({
      next: data => {
        this.data.set(data);
        this.busy.set(false);
      },
      error: error => {
        this.data.set(null);
        this.error.set(leaveError(error));
        this.busy.set(false);
      }
    });
  }

  submit() {
    this.form.markAllAsTouched();
    const input = this.form.getRawValue();
    if (this.form.invalid || !input.leaveType || this.busy()) return;
    this.save(this.api.create({ ...input, leaveType: input.leaveType }), true);
  }

  cancel(id: number) {
    this.save(this.api.cancel(id), false);
  }

  private save(action: Observable<LeaveRequest>, reset: boolean) {
    this.error.set('');
    this.busy.set(true);
    action.subscribe({
      next: () => {
        if (reset) this.form.reset();
        this.load();
      },
      error: error => {
        this.error.set(leaveError(error));
        this.busy.set(false);
      }
    });
  }
}
