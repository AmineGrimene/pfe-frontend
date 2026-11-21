import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { AuthService } from './auth.service';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./login/login').then(m => m.Login) },
  {
    path: 'admin',
    canActivateChild: [() => {
      const auth = inject(AuthService);
      if (auth.getAdminToken()) return true;

      auth.logout();
      return inject(Router).createUrlTree(['/login']);
    }],
    loadComponent: () => import('./admin/admin').then(m => m.Admin),
    children: [
      { path: '', redirectTo: 'users', pathMatch: 'full' },
      { path: 'users', loadComponent: () => import('./users/users').then(m => m.Users) },
      {
        path: 'projects',
        data: { resource: 'projects' },
        loadComponent: () => import('./admin/catalog').then(m => m.Catalog)
      },
      {
        path: 'activities',
        data: { resource: 'activities' },
        loadComponent: () => import('./admin/catalog').then(m => m.Catalog)
      }
    ]
  },
  { path: '', redirectTo: 'login', pathMatch: 'full' },
  { path: '**', redirectTo: 'login' }
];
