import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { timer } from 'rxjs';
import { AppFooter } from '../app-footer';
import { PageNavigation } from '../page-navigation';
import { AuthService } from '../auth.service';

@Component({
  selector: 'app-collaborator-layout',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, PageNavigation, AppFooter],
  templateUrl: './collaborator-layout.html',
  styleUrl: '../admin/admin-dashboard.css'
})
export class CollaboratorLayout implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly user = this.auth.currentUser;
  readonly initials = `${this.user?.firstName.charAt(0) ?? ''}${this.user?.lastName.charAt(0) ?? ''}`;
  readonly navigationOpen = signal(false);

  ngOnInit(): void {
    timer(new Date(this.auth.expiresAt)).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.logout(true));
  }

  logout(sessionExpired = false): void {
    this.auth.logout();
    void this.router.navigate(['/login'], { replaceUrl: true, state: { sessionExpired } });
  }
}
