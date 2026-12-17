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

const loadTeam = () => import('./manager/team').then(m => m.Team);
const loadProfile = () => import('./profile/profile').then(m => m.Profile);
const loadOrganization = () => import('./organization/organization').then(m => m.Organization);

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./login/login').then(m => m.Login) },
  {
    path: 'admin',
    canActivateChild: [requireRole('ADMIN')],
    loadComponent: () => import('./admin/admin').then(m => m.Admin),
    children: [
      { path: 'organisation', loadComponent: loadOrganization },
      { path: 'mon-profil', loadComponent: loadProfile },
      { path: '', pathMatch: 'full', loadComponent: () => import('./admin/admin-overview').then(m => m.AdminOverview) },
      { path: 'conges', loadComponent: () => import('./leave/admin-balances').then(m => m.AdminBalances) },
      { path: 'calendrier', loadComponent: () => import('./holidays/company-calendar').then(m => m.CompanyCalendar) },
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
    path: 'manager',
    canActivate: [requireRole('MANAGER')],
    canActivateChild: [requireRole('MANAGER')],
    loadComponent: () => import('./manager/manager-layout').then(m => m.ManagerLayout),
    children: [
      { path: 'organisation', loadComponent: loadOrganization },
      { path: 'mon-profil', loadComponent: loadProfile },
      { path: '', pathMatch: 'full', loadComponent: () => import('./manager/manager-dashboard').then(m => m.ManagerDashboard) },
      { path: 'validations', loadComponent: () => import('./manager/manager').then(m => m.Manager) },
      { path: 'mon-cra', loadComponent: () => import('./cra/cra').then(m => m.Cra) },
      { path: 'conges', loadComponent: () => import('./leave/team-leave').then(m => m.TeamLeave) },
      { path: 'suivi-equipe', loadComponent: loadTeam },
      { path: 'suivi-equipe/:userId', loadComponent: loadTeam },
      { path: 'suivi-equipe/:userId/cra/:year/:month', loadComponent: loadTeam }
    ]
  },
  {
    path: 'collaborateur',
    canActivate: [requireRole('COLLABORATEUR')],
    canActivateChild: [requireRole('COLLABORATEUR')],
    loadComponent: () => import('./collaborator/collaborator-layout').then(m => m.CollaboratorLayout),
    children: [
      { path: 'organisation', loadComponent: loadOrganization },
      { path: 'mon-profil', loadComponent: loadProfile },
      { path: '', pathMatch: 'full', loadComponent: () => import('./collaborator/collaborator-dashboard').then(m => m.CollaboratorDashboard) },
      { path: 'mon-cra', loadComponent: () => import('./cra/cra').then(m => m.Cra) },
      { path: 'mes-conges', loadComponent: () => import('./leave/my-leave').then(m => m.MyLeave) },
      { path: 'historique', loadComponent: () => import('./collaborator/collaborator-history').then(m => m.CollaboratorHistory) },
      { path: 'historique/:year/:month', loadComponent: () => import('./collaborator/collaborator-history').then(m => m.CollaboratorHistory) }
    ]
  },
  { path: '', redirectTo: 'login', pathMatch: 'full' },
  { path: '**', redirectTo: 'login' }
];
