import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { forkJoin, throwError } from 'rxjs';
import { AuthService } from '../auth.service';

export type CraStatus = 'BROUILLON' | 'SOUMIS' | 'REJETE' | 'VALIDE';

export interface CraEntry {
  id: number;
  date: string;
  projectId: number | null;
  activityId: number;
  fraction: number;
  comment: string | null;
}

export interface CraResponse {
  id: number;
  year: number;
  month: number;
  status: CraStatus;
  entries: CraEntry[];
  rejectionReason: string | null;
  validatedBy: number | null;
  validatedAt: string | null;
}

interface CatalogLabel {
  id: number;
  name: string;
}

@Injectable({ providedIn: 'root' })
export class CraService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly url = 'http://localhost:8081/api';

  read(year: number, month: number) {
    return this.get<CraResponse>(`/cra/${year}/${month}`);
  }

  catalog() {
    return forkJoin({
      projects: this.get<CatalogLabel[]>('/projects'),
      work: this.get<CatalogLabel[]>('/activities?type=TRAVAIL'),
      absences: this.get<CatalogLabel[]>('/activities?type=ABSENCE')
    });
  }

  private get<T>(path: string) {
    const token = this.auth.getCollaboratorToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.get<T>(`${this.url}${path}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
  }
}
