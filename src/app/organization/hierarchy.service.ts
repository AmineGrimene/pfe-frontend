import { API_URL } from '../api-url';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { throwError } from 'rxjs';
import { AuthService, type UserProfile } from '../auth.service';

export interface HierarchyMember extends Pick<UserProfile, 'id' | 'firstName' | 'lastName' | 'role'> {
  hasPhoto?: boolean;
  email?: string | null;
  managerId: number | null;
  active: boolean;
}

@Injectable({ providedIn: 'root' })
export class HierarchyService {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);

  load() {
    const token = this.auth.getAdminToken() ?? this.auth.getManagerToken() ?? this.auth.getCollaboratorToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.get<HierarchyMember[]>(API_URL + '/hierarchy', {
      headers: { Authorization: `Bearer ${token}` }
    });
  }
}
