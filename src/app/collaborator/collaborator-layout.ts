import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { timer } from 'rxjs';
import { Avatar } from '../avatar';
import { Chatbot } from '../chatbot/chatbot';
import { AppFooter } from '../app-footer';
import { PageNavigation } from '../page-navigation';
import { AuthService } from '../auth.service';

@Component({
  selector: 'app-collaborator-layout',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, PageNavigation, AppFooter, Avatar, Chatbot],
  templateUrl: './collaborator-layout.html',
  styleUrl: '../admin/admin-dashboard.css'
})
export class CollaboratorLayout implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  get user() { return this.auth.currentUser; }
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
