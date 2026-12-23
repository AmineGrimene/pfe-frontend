import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { catchError, filter, map, merge, of, startWith, Subject, switchMap, timer } from 'rxjs';
import { ManagerService } from './manager.service';
import { LeaveService, leaveError } from '../leave/leave.service';
import { Avatar } from '../avatar';
import { Chatbot } from '../chatbot/chatbot';
import { AppFooter } from '../app-footer';
import { PageNavigation } from '../page-navigation';
import { AuthService } from '../auth.service';

@Component({
  selector: 'app-manager-layout',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, PageNavigation, AppFooter, Avatar, Chatbot],
  templateUrl: './manager-layout.html',
  styleUrls: ['../admin/admin-dashboard.css', '../admin/admin-page.css', './manager-layout.css']
})
export class ManagerLayout implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  get user() { return this.auth.currentUser; }
  readonly navigationOpen = signal(false);
  private readonly api = inject(ManagerService);
  private readonly refresh = new Subject<void>();

  // NavigationEnd couvre aussi la première entrée dans l’espace manager.
  readonly submittedQueue = toSignal(merge(
    this.router.events.pipe(filter(event => event instanceof NavigationEnd)),
    this.refresh
  ).pipe(
    switchMap(() => this.api.submitted().pipe(
      map(items => ({ items: items.filter(item => item.status === 'SOUMIS') } as const)),
      catchError((error: HttpErrorResponse) => {
        if (error.status === 401) this.logout(true);
        const message = error.status === 403 ? 'Vous n’avez pas accès à cette file.'
          : error.status === 0 ? 'Impossible de joindre le serveur. Vérifiez votre connexion.'
          : 'Impossible de charger les CRA soumis.';
        return of({ error: message } as const);
      }),
      startWith(null)
    ))
  ));

  readonly pendingCount = computed(() => {
    const queue = this.submittedQueue();
    return queue && 'items' in queue ? queue.items.length : null;
  });

  refreshSubmitted(): void {
    this.refresh.next();
  }

  private readonly leaves = inject(LeaveService);
  private readonly leaveRefresh = new Subject<void>();
  readonly leaveChanges = merge(
    this.router.events.pipe(filter(event => event instanceof NavigationEnd)),
    this.leaveRefresh
  );

  readonly leaveQueue = toSignal(this.leaveChanges.pipe(
    switchMap(() => this.leaves.pending().pipe(
      map(items => ({ items, error: '' })),
      catchError(error => of({ items: [], error: leaveError(error) })),
      startWith(undefined)
    ))
  ));

  readonly pendingLeaveCount = computed(() => {
    const queue = this.leaveQueue();
    return queue?.error ? null : queue?.items.length;
  });

  refreshLeaves(): void {
    this.leaveRefresh.next();
  }

  ngOnInit(): void {
    timer(new Date(this.auth.expiresAt)).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.logout(true));
  }

  logout(expired = false): void {
    this.auth.logout();
    void this.router.navigate(['/login'], { replaceUrl: true, state: { sessionExpired: expired } });
  }
}
