import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { catchError, EMPTY, finalize, switchMap } from 'rxjs';
import { AuthService, ROLE_HOME } from '../auth.service';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule],
  templateUrl: './login.html',
  styleUrl: './login.css'
})
export class Login {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly loading = signal(false);
  readonly passwordVisible = signal(false);
  readonly notice = signal(
    this.router.currentNavigation()?.extras.state?.['sessionExpired']
      ? 'La session est invalide ou expirée. Reconnectez-vous.'
      : ''
  );
  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required]
  });

  submit(): void {
    if (this.loading()) return;

    this.notice.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    this.loading.set(true);
    this.auth.login(this.form.getRawValue()).pipe(
      switchMap(({ accessToken }) => this.auth.confirmSession(accessToken).pipe(
        catchError(error => {
          this.form.controls.password.reset();
          this.passwordVisible.set(false);
          this.notice.set(error.status === 401 || error.status === 403
            ? 'La session est invalide ou expirée. Reconnectez-vous.'
            : 'Impossible de confirmer votre session. Réessayez dans un instant.');
          return EMPTY;
        })
      )),
      finalize(() => this.loading.set(false))
    ).subscribe({
      next: user => {
        this.form.controls.password.reset();
        this.passwordVisible.set(false);
        void this.router.navigateByUrl(ROLE_HOME[user.role], { replaceUrl: true });
      },
      error: (error: HttpErrorResponse) => {
        switch (error.status) {
          case 400:
            this.notice.set('La demande de connexion est invalide. Vérifiez les champs saisis.');
            break;
          case 401:
            this.notice.set('Adresse e-mail ou mot de passe incorrect.');
            break;
          case 0:
            this.notice.set('Impossible de joindre le serveur. Réessayez dans un instant.');
            break;
          default:
            this.notice.set('La connexion a échoué. Réessayez dans un instant.');
        }
      }
    });
  }

  forgotPassword(): void {
    this.notice.set('Pour réinitialiser votre mot de passe, contactez votre administrateur.');
  }
}
