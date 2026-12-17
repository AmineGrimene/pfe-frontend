import { API_URL } from '../api-url';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { AuthService, type Role } from '../auth.service';

export interface UpdateUser {
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
}

export interface CreateUser extends UpdateUser {
  password: string;
}

export interface User extends UpdateUser {
  id: number;
  active: boolean;
  managerId: number | null;
}

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly url = API_URL + '/admin/users';

  list(): Observable<User[]> {
    return this.request<User[]>('GET');
  }

  create(user: CreateUser): Observable<User> {
    return this.request('POST', '', user);
  }

  update(id: number, user: UpdateUser): Observable<User> {
    return this.request('PUT', `/${id}`, user);
  }

  setManager(id: number, managerId: number | null): Observable<User> {
    return this.request('PATCH', `/${id}/manager`, { managerId });
  }

  setActive(id: number, active: boolean): Observable<User> {
    return this.request('PATCH', `/${id}/status`, { active });
  }

  private request<T>(method: string, path = '', body?: object): Observable<T> {
    const token = this.auth.getAdminToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.request<T>(method, this.url + path, {
      body,
      headers: { Authorization: `Bearer ${token}` }
    });
  }
}
