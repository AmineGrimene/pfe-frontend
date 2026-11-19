import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { AuthService } from './auth.service';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./login/login').then(m => m.Login) },
  {
    path: 'admin/users',
    canActivate: [() => {
      const auth = inject(AuthService);
      if (auth.getAdminToken()) return true;

      auth.logout();
      return inject(Router).createUrlTree(['/login']);
    }],
    loadComponent: () => import('./users/users').then(m => m.Users)
  },
  { path: '', redirectTo: 'login', pathMatch: 'full' },
  { path: '**', redirectTo: 'login' }
];
