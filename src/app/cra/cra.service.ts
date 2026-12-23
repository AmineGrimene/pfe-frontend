import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { forkJoin, throwError } from 'rxjs';
import { API_URL } from '../api-url';
import { AuthService } from '../auth.service';

export type CraStatus = 'BROUILLON' | 'SOUMIS' | 'REJETE' | 'VALIDE';
export type ActivityType = 'TRAVAIL' | 'ABSENCE';

export interface CraEntry {
  id: number;
  date: string;
  projectId: number | null;
  activityId: number;
  fraction: number;
  comment: string | null;
}

export type CraEntryInput = Omit<CraEntry, 'id'>;

export interface CraSuggestion extends Omit<CraEntryInput, 'comment'> {
  confidence: number | null;
  comment?: string | null;
}

interface CraPrefill {
  year: number;
  month: number;
  message: string | null;
  suggestions: CraSuggestion[];
}

export type CraBatchInput = Omit<CraEntryInput, 'date'> & { dates: string[] };
export type CraBatchUpdateInput = Omit<CraEntryInput, 'date'> & { entryIds: number[] };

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

export type CraSummary = Pick<CraResponse, 'year' | 'month' | 'status'> & { totalDeclaredDays: number };

export interface CatalogLabel {
  id: number;
  name: string;
}

export interface ActivityLabel extends CatalogLabel {
  type: ActivityType;
}

@Injectable({ providedIn: 'root' })
export class CraService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly url = API_URL;

  read(year: number, month: number) {
    return this.request<CraResponse>('GET', `/cra/${year}/${month}`);
  }

  exportPdf(year: number, month: number) {
    const token = this.getToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.get(`${this.url}/cra/${year}/${month}/pdf`, {
      responseType: 'blob',
      headers: { Authorization: `Bearer ${token}` }
    });
  }

  history() {
    return this.request<CraSummary[]>('GET', '/cra');
  }

  submit(year: number, month: number) {
    return this.request<CraResponse>('POST', `/cra/${year}/${month}/submit`);
  }

  assignedProjects() {
    return this.request<CatalogLabel[]>('GET', '/projects/me');
  }

  prefill(year: number, month: number) {
    return this.request<CraPrefill>('GET', `/cra/${year}/${month}/prefill`);
  }

  acceptPrefill(year: number, month: number, entries: CraEntryInput[]) {
    return this.request<CraEntry[]>('POST', `/cra/${year}/${month}/entries/prefill`, entries);
  }

  createEntry(year: number, month: number, input: CraEntryInput) {
    return this.request<CraEntry>('POST', `/cra/${year}/${month}/entries`, input);
  }

  createBatch(year: number, month: number, input: CraBatchInput) {
    return this.request<CraEntry[]>('POST', `/cra/${year}/${month}/entries/batch`, input);
  }

  updateBatch(year: number, month: number, input: CraBatchUpdateInput) {
    return this.request<CraEntry[]>('PUT', `/cra/${year}/${month}/entries/batch`, input);
  }

  updateEntry(year: number, month: number, id: number, input: CraEntryInput) {
    return this.request<CraEntry>('PUT', `/cra/${year}/${month}/entries/${id}`, input);
  }

  deleteEntry(year: number, month: number, id: number) {
    return this.request<void>('DELETE', `/cra/${year}/${month}/entries/${id}`);
  }

  catalog() {
    return forkJoin({
      projects: this.request<CatalogLabel[]>('GET', '/projects'),
      work: this.request<ActivityLabel[]>('GET', '/activities?type=TRAVAIL'),
      absences: this.request<ActivityLabel[]>('GET', '/activities?type=ABSENCE')
    });
  }

  private request<T>(method: string, path: string, body?: CraEntryInput | CraBatchInput | CraBatchUpdateInput | CraEntryInput[]) {
    const token = this.getToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.request<T>(method, `${this.url}${path}`, {
      body,
      headers: { Authorization: `Bearer ${token}` }
    });
  }

  private getToken() {
    return this.auth.getCollaboratorToken() ?? this.auth.getManagerToken();
  }
}
