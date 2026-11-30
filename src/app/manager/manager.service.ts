import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, forkJoin, of, throwError } from 'rxjs';
import { AuthService } from '../auth.service';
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

@Injectable({ providedIn: 'root' })
export class ManagerService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  submitted() {
    return this.request<SubmittedCra[]>('GET', '/manager/cra/submitted');
  }

  detail(item: SubmittedCra) {
    return this.request<CraResponse>('GET', this.craPath(item));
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

  private craPath({ userId, year, month }: SubmittedCra): string {
    return `/manager/users/${userId}/cra/${year}/${month}`;
  }

  private request<T>(method: string, path: string, body?: { reason: string }) {
    const token = this.auth.getManagerToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.request<T>(method, `http://localhost:8081/api${path}`, {
      body,
      headers: { Authorization: `Bearer ${token}` }
    });
  }
}
