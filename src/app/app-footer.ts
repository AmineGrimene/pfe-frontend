import { Component } from '@angular/core';

@Component({
  selector: 'app-footer',
  template: `
    <footer>
      <div class="product">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M7 3v4m10-4v4M3 10h18M9 15l2 2 4-4" />
        </svg>
        <div>
          <strong>Devoteam CRA</strong>
          <span>Plateforme de suivi des activités</span>
        </div>
      </div>
      <span class="year">© {{ year }} · DEVO</span>
    </footer>
  `,
  styles: `
    :host {
      display: block;
      background: #fafafb;
      border-top: 1px solid var(--layout-line);
      color: var(--muted);
      font-size: 13px;
      line-height: 1.5;
    }
    footer {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 16px;
      max-width: 1280px;
      margin-inline: auto;
      padding: 16px var(--page-gutter);
      overflow-wrap: anywhere;
    }
    .product { display: flex; align-items: center; gap: 12px; }
    svg {
      flex: none;
      width: 22px;
      height: 22px;
      fill: none;
      stroke: var(--accent-dark);
      stroke-width: 1.7;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    strong { display: block; color: #28313b; font-size: 15px; }
    .year { white-space: nowrap; }
    @media (max-width: 540px) {
      footer { gap: 8px; padding-block: 14px; }
      .product { gap: 8px; }
      strong { font-size: 14px; }
    }
  `
})
export class AppFooter {
  readonly year = new Date().getFullYear();
}
