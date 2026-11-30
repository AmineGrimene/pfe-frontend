import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, EMPTY, map, of, startWith, switchMap, timer } from 'rxjs';
import { AuthService } from '../auth.service';
import { CraResponse, CraService, CraStatus } from './cra.service';

type CraView =
  | { kind: 'loading' | 'empty' | 'invalid' }
  | { kind: 'ready'; cra: CraResponse }
  | { kind: 'error'; message: string };

@Component({
  selector: 'app-cra',
  imports: [DatePipe, ReactiveFormsModule, RouterLink],
  templateUrl: './cra.html',
  styleUrls: ['../admin/admin-dashboard.css', './cra.css']
})
export class Cra implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly service = inject(CraService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly today = new Date();

  readonly user = this.auth.currentUser;
  readonly initials = `${this.user?.firstName.charAt(0) ?? ''}${this.user?.lastName.charAt(0) ?? ''}`;
  readonly navigationOpen = signal(false);
  readonly months = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août',
    'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  readonly statuses: Record<CraStatus, string> = {
    BROUILLON: 'Brouillon', SOUMIS: 'Soumis', REJETE: 'Rejeté', VALIDE: 'Validé'
  };
  readonly fraction = new Intl.NumberFormat('fr-FR');
  readonly projectNames = signal(new Map<number, string>());
  readonly activityNames = signal(new Map<number, string>());
  readonly catalogLoading = signal(true);
  readonly catalogUnavailable = signal(false);

  readonly period = inject(FormBuilder).nonNullable.group({
    month: this.today.getMonth() + 1,
    year: [this.today.getFullYear(), [
      Validators.required, Validators.min(1), Validators.max(9999), Validators.pattern(/^\d+$/)
    ]]
  });

  readonly view = toSignal(this.period.valueChanges.pipe(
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
          if (error.status === 404) return of<CraView>({ kind: 'empty' });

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

  ngOnInit(): void {
    timer(new Date(this.auth.expiresAt)).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.logout(true));

    this.service.catalog().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ projects, work, absences }) => {
        this.projectNames.set(new Map(projects.map(({ id, name }) => [id, name])));
        this.activityNames.set(new Map([...work, ...absences].map(({ id, name }) => [id, name])));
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
    this.auth.logout();
    void this.router.navigate(['/login'], { replaceUrl: true, state: { sessionExpired } });
  }
}
