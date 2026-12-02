import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { AuthService, Role, ROLE_HOME } from './auth.service';

function requireRole(role: Role): CanActivateFn {
  return () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const user = auth.currentUser;

    if (!user) {
      auth.logout();
      return router.createUrlTree(['/login']);
    }

    return user.role === role || router.parseUrl(ROLE_HOME[user.role]);
  };
}

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./login/login').then(m => m.Login) },
  {
    path: 'admin',
    canActivateChild: [requireRole('ADMIN')],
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
  {
    path: 'manager/mon-cra',
    canActivate: [requireRole('MANAGER')],
    loadComponent: () => import('./cra/cra').then(m => m.Cra)
  },
  { path: 'manager', canActivate: [requireRole('MANAGER')], loadComponent: () => import('./manager/manager').then(m => m.Manager) },
  {
    path: 'collaborateur',
    canActivate: [requireRole('COLLABORATEUR')],
    loadComponent: () => import('./cra/cra').then(m => m.Cra)
  },
  { path: '', redirectTo: 'login', pathMatch: 'full' },
  { path: '**', redirectTo: 'login' }
];
