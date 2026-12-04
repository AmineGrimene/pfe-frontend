import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, tap } from 'rxjs';
import { ManagerService } from '../manager/manager.service';
import { CraService } from './cra.service';

@Component({
  selector: 'app-cra-pdf-export',
  styleUrl: '../admin/admin-page.css',
  template: `
    <button type="button" [disabled]="loading()" (click)="download()">
      {{ loading() ? 'Export en cours…' : 'Exporter PDF' }}
    </button>
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
  `
})
export class CraPdfExport {
  private readonly personalCra = inject(CraService);
  private readonly teamCra = inject(ManagerService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);

  readonly year = input.required<number>();
  readonly month = input.required<number>();
  readonly userId = input<number>();
  readonly sessionExpired = output<void>();
  readonly loading = signal(false);
  readonly error = signal('');

  download(): void {
    if (this.loading()) return;

    const year = this.year();
    const month = this.month();
    const userId = this.userId();
    const period = `${year}-${String(month).padStart(2, '0')}`;
    const filename = userId === undefined
      ? `CRA-${period}.pdf`
      : `CRA-collaborateur-${userId}-${period}.pdf`;
    const request = userId === undefined
      ? this.personalCra.exportPdf(year, month)
      : this.teamCra.exportPdf({ userId, year, month });

    this.error.set('');
    this.loading.set(true);
    request.pipe(
      tap(blob => this.saveFile(blob, filename)),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false))
    ).subscribe({ error: (error: unknown) => this.handleError(error) });
  }

  private saveFile(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = filename;
    this.document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  private handleError(error: unknown): void {
    const status = error instanceof HttpErrorResponse ? error.status : undefined;
    switch (status) {
      case 401: this.sessionExpired.emit(); break;
      case 403: this.error.set('Vous n’avez pas accès à cet export.'); break;
      case 404: this.error.set('Aucun PDF disponible pour ce CRA.'); break;
      default: this.error.set('Impossible de télécharger le PDF. Réessayez dans un instant.');
    }
  }
}
