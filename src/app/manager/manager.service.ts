import { API_URL } from '../api-url';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, forkJoin, of, throwError } from 'rxjs';
import { AuthService, type UserProfile } from '../auth.service';
import type { CatalogLabel, CraResponse, CraStatus } from '../cra/cra.service';

export interface SubmittedCra {
  id: number;
  userId: number;
  firstName: string;
  lastName: string;
  year: number;
  month: number;
  status: CraStatus;
}

export type TeamMember = Pick<UserProfile, 'id' | 'firstName' | 'lastName' | 'email'>;

type CraPeriod = Pick<CraResponse, 'year' | 'month'>;
type ManagerCraKey = CraPeriod & Pick<SubmittedCra, 'userId'>;

export interface ManagerDashboardResponse extends CraPeriod {
  directCollaboratorCount: number;
  craCounts: Record<CraStatus, number>;
  withoutCraCount: number;
  requiresAction: (Pick<SubmittedCra, 'userId' | 'firstName' | 'lastName'> & {
    status: 'NON_COMMENCE' | 'BROUILLON' | 'REJETE';
  })[];
}

export type TeamCraSummary = CraPeriod & Pick<CraResponse, 'status'> & { totalDeclaredDays: number };

@Injectable({ providedIn: 'root' })
export class ManagerService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly url = API_URL;

  dashboard(year: number, month: number) {
    return this.request<ManagerDashboardResponse>('GET', `/manager/cra/dashboard/${year}/${month}`);
  }

  submitted() {
    return this.request<SubmittedCra[]>('GET', '/manager/cra/submitted');
  }

  users() {
    return this.request<TeamMember[]>('GET', '/manager/users');
  }

  history(userId: number) {
    return this.request<TeamCraSummary[]>('GET', `/manager/users/${userId}/cras`);
  }

  detail(item: ManagerCraKey) {
    return this.request<CraResponse>('GET', this.craPath(item));
  }

  exportPdf(item: ManagerCraKey) {
    const token = this.auth.getManagerToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.get(`${this.url}${this.craPath(item)}/pdf`, {
      responseType: 'blob',
      headers: { Authorization: `Bearer ${token}` }
    });
  }

  validate(item: SubmittedCra) {
    return this.request<CraResponse>('POST', `${this.craPath(item)}/validate`);
  }

  reject(item: SubmittedCra, reason: string) {
    return this.request<CraResponse>('POST', `${this.craPath(item)}/reject`, { reason });
  }

  catalog() {
    return forkJoin({
      projects: this.labels('/projects'),
      work: this.labels('/activities?type=TRAVAIL'),
      absences: this.labels('/activities?type=ABSENCE')
    });
  }

  private labels(path: string) {
    return this.request<CatalogLabel[]>('GET', path).pipe(catchError((error: HttpErrorResponse) =>
      error.status === 401 ? throwError(() => error) : of([] as CatalogLabel[])));
  }

  private craPath({ userId, year, month }: ManagerCraKey): string {
    return `/manager/users/${userId}/cra/${year}/${month}`;
  }

  private request<T>(method: string, path: string, body?: { reason: string }) {
    const token = this.auth.getManagerToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.request<T>(method, `${this.url}${path}`, {
      body,
      headers: { Authorization: `Bearer ${token}` }
    });
  }
}
