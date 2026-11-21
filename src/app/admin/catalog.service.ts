import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { AuthService } from '../auth.service';

export type CatalogResource = 'projects' | 'activities';

export interface CatalogInput {
  name: string;
  description: string;
}

export interface CatalogItem extends CatalogInput {
  id: number;
  active: boolean;
}

@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly url = 'http://localhost:8081/api/admin';

  list(resource: CatalogResource): Observable<CatalogItem[]> {
    return this.request('GET', resource);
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

  private request<T>(method: string, path: string, body?: object): Observable<T> {
    const token = this.auth.getAdminToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.request<T>(method, `${this.url}/${path}`, {
      body,
      headers: { Authorization: `Bearer ${token}` }
    });
  }
}
