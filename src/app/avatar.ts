import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { AuthService } from './auth.service';
import type { HierarchyMember } from './organization/hierarchy.service';

type Person = Pick<HierarchyMember, 'id' | 'firstName' | 'lastName' | 'hasPhoto'>;

@Component({
  selector: 'app-avatar',
  host: { 'aria-hidden': 'true' },
  template: `
    @if (src(); as url) {
      <img [src]="url" alt="" (error)="failed()" />
    } @else {
      {{ initials() }}
    }
  `,
  styles: `
    :host {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      overflow: hidden;
      vertical-align: middle;
      color: var(--accent-dark);
      background: var(--accent-light);
      font-size: 13px;
      font-weight: 700;
    }
    img { display: block; width: 100%; height: 100%; object-fit: cover; min-width: 0; min-height: 0; }
  `
})
export class Avatar {
  private readonly auth = inject(AuthService);
  readonly person = input.required<Person | null>();
  readonly unavailable = output<number>();
  readonly src = signal<string | null>(null);
  readonly initials = computed(() => {
    const person = this.person();
    return person ? (person.firstName.trim().charAt(0) + person.lastName.trim().charAt(0)).toUpperCase() : '';
  });
  private readonly photo = computed(() => {
    const person = this.person();
    return person?.hasPhoto === true ? this.auth.photoFor(person.id) : null;
  });

  constructor() {
    effect(onCleanup => {
      const photo = this.photo();
      if (!photo) return;
      const subscription = photo.subscribe({
        next: blob => {
          if (blob?.size && blob.type === 'image/jpeg') this.src.set(URL.createObjectURL(blob));
          else this.failed();
        },
        error: error => this.failed(error.status)
      });
      onCleanup(() => {
        subscription.unsubscribe();
        this.release();
      });
    });
  }

  failed(status = 0) {
    this.release();
    this.unavailable.emit(status);
  }

  private release() {
    const url = this.src();
    if (url) URL.revokeObjectURL(url);
    this.src.set(null);
  }
}
