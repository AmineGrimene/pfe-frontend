import { API_URL } from '../api-url';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, Observable, throwError } from 'rxjs';
import { AuthService } from '../auth.service';

export type CatalogResource = 'projects' | 'activities';

export interface CatalogInput {
  name: string;
  description: string;
}

export interface CatalogItem extends CatalogInput {
  id: number;
  active: boolean;
  type?: 'TRAVAIL' | 'ABSENCE';
}

@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly url = API_URL + '/admin';

  list(resource: CatalogResource, includeAbsences = false): Observable<CatalogItem[]> {
    const items = this.request<CatalogItem[]>('GET', resource);
    if (resource === 'activities' && !includeAbsences) {
      return items.pipe(map(activities => activities.filter(activity => activity.type === 'TRAVAIL')));
    }

    return items;
  }

  create(resource: CatalogResource, input: CatalogInput): Observable<CatalogItem> {
    return this.request('POST', resource, input);
  }

  update(resource: CatalogResource, id: number, input: CatalogInput): Observable<CatalogItem> {
    return this.request('PUT', `${resource}/${id}`, input);
  }

  setActive(resource: CatalogResource, id: number, active: boolean): Observable<CatalogItem> {
    return this.request('PATCH', `${resource}/${id}/status`, { active });
  }

  availableProjects() {
    return this.auth.getAdminToken() ? this.list('projects') : this.projectRequest<CatalogItem[]>('GET', 'projects');
  }

  assignedProjects(userId: number) {
    return this.projectRequest<CatalogItem[]>('GET', `manager/users/${userId}/projects`);
  }

  setAssignment(userId: number, projectId: number, assigned: boolean) {
    return this.projectRequest<void>(assigned ? 'PUT' : 'DELETE', `manager/users/${userId}/projects/${projectId}`);
  }

  private projectRequest<T>(method: string, path: string) {
    const token = this.auth.getAdminToken() ?? this.auth.getManagerToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));
    return this.http.request<T>(method, `${API_URL}/${path}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
  }

  private request<T>(method: string, path: string, body?: object): Observable<T> {
    const token = this.auth.getAdminToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.request<T>(method, `${this.url}/${path}`, {
      body,
      headers: { Authorization: `Bearer ${token}` }
    });
  }
}
