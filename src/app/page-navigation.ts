import { Component, ElementRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';

type Period = { year: number; month: number };

class Visit {
  period?: Period;
  constructor(readonly url: string) {}
}

// Only an explicit return restores a selection made locally on the previous page.
export function injectReturnPeriod() {
  const info = inject(Router).currentNavigation()?.extras.info;
  return info instanceof Visit ? info.period : undefined;
}

@Component({
  selector: 'app-page-navigation',
  template: `
    @if (secondary()) {
      <div class="back-row">
        <button type="button" (click)="back()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7" /></svg>
          Retour
        </button>
      </div>
    }
    <ng-content />
  `,
  styleUrl: './admin/admin-page.css',
  styles: `
    .back-row {
      max-width: 1280px;
      margin: auto;
      padding: 20px clamp(20px, 4vw, 48px) 0;
    }
    button {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
    }
    svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  `,
  host: { '[style.--page-top]': "secondary() ? '12px' : null" }
})
export class PageNavigation {
  private readonly router = inject(Router);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly home = '/' + inject(ActivatedRoute).snapshot.url[0].path;
  // The layout can be rendered after the first NavigationEnd.
  private readonly visits = [new Visit(this.router.url)];
  readonly secondary = signal(this.router.url.split(/[?#]/)[0] !== this.home);

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (!(event instanceof NavigationEnd)) return;
      const url = event.urlAfterRedirects;
      const path = url.split(/[?#]/)[0];
      const navigation = this.router.currentNavigation();
      const target = navigation?.extras.info;
      this.secondary.set(path !== this.home);
      if (path === this.home) {
        this.visits.length = 0;
      } else if (target instanceof Visit) {
        this.visits.pop();
        return;
      } else if (navigation?.trigger === 'popstate' && this.visits.at(-2)?.url === url) {
        this.visits.pop();
        return;
      }
      if (this.visits.at(-1)?.url !== url) this.visits.push(new Visit(url));
    });
  }

  leaving(page: { navigationPeriod?: () => Period | undefined }) {
    const current = this.visits.at(-1);
    if (current) current.period = page.navigationPeriod?.();
  }

  back() {
    const content = this.element.nativeElement;
    const reason = content.querySelector<HTMLTextAreaElement>('textarea[name="reason"]');
    // The CRA editor also uses buttons that update controls without marking them dirty.
    const editing = content.querySelector('form.ng-dirty, .declaration-editor, .calendar-layout.painting');
    if ((editing || reason?.value) &&
        !confirm('Quitter cette page et abandonner les modifications non enregistrées ?')) return;

    const previous = this.visits.at(-2);
    void this.router.navigateByUrl(previous?.url ?? this.home, { info: previous, replaceUrl: true });
  }
}
