import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { timer } from 'rxjs';
import { AuthService } from '../auth.service';

@Component({
  selector: 'app-home',
  styleUrl: '../admin/admin.css',
  template: `
    <header class="header">
      <div class="header-content">
        <div class="brand">
          <img src="images/devoteam-logo.png" alt="" width="42" height="42">
          <span>devoteam</span>
          <strong>CRA</strong>
        </div>
        <button type="button" (click)="logout()">Se déconnecter</button>
      </div>
    </header>
    <main>
      <h1>{{ user?.role === 'MANAGER' ? 'Espace manager' : 'Espace collaborateur' }}</h1>
      <p>Bienvenue, {{ user?.firstName }} {{ user?.lastName }}.</p>
    </main>
  `,
  styles: `main { width: min(100% - 2rem, 72rem); margin: 2rem auto; }`
})
export class Home implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly user = this.auth.currentUser;

  ngOnInit(): void {
    timer(new Date(this.auth.expiresAt)).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.logout(true));
  }

  logout(sessionExpired = false): void {
    this.auth.logout();
    void this.router.navigate(['/login'], { replaceUrl: true, state: { sessionExpired } });
  }
}
