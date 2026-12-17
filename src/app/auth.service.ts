import { API_URL } from './api-url';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { concatWith, filter, finalize, NEVER, Observable, shareReplay, tap, throwError } from 'rxjs';

export type Role = 'ADMIN' | 'MANAGER' | 'COLLABORATEUR';

export const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/admin',
  MANAGER: '/manager',
  COLLABORATEUR: '/collaborateur'
};

export interface UserProfile {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  hasPhoto: boolean;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: UserProfile;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly api = API_URL;
  private readonly url = this.api + '/auth';
  private readonly photos = new Map<number, Observable<Blob>>();
  private readonly accessToken = signal<string | null>(null);
  private readonly user = signal<UserProfile | null>(null);
  private expiration = 0;

  get expiresAt(): number {
    return this.expiration;
  }

  get currentUserId(): number | null {
    return this.user()?.id ?? null;
  }

  get currentUser(): UserProfile | null {
    return this.accessToken() && this.expiration > Date.now() ? this.user() : null;
  }

  photoFor(id: number) {
    const me = this.currentUser;
    const token = this.accessToken();
    if (!me || !token) return null;
    const cached = this.photos.get(id);
    if (cached) return cached;

    const url = id === me.id ? this.url + '/me/photo' : this.api + '/users/' + id + '/photo';
    const photo: Observable<Blob> = this.http.get(url, {
      responseType: 'blob',
      headers: { Authorization: `Bearer ${token}` }
    }).pipe(
      // Share the JPEG only while at least one avatar is using it.
      concatWith(NEVER),
      finalize(() => {
        if (this.photos.get(id) === photo) this.photos.delete(id);
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );
    this.photos.set(id, photo);
    return photo;
  }

  uploadPhoto(file: File) {
    const data = new FormData();
    data.append('file', file);
    return this.putAccount<UserProfile>('/me/photo', data).pipe(
      tap(user => {
        this.photos.delete(user.id);
        this.user.set(user);
      })
    );
  }

  deletePhoto() {
    const token = this.accessToken();
    const me = this.currentUser;
    if (!token || !me) return throwError(() => new HttpErrorResponse({ status: 401 }));
    return this.http.delete<void>(this.url + '/me/photo', {
      headers: { Authorization: `Bearer ${token}` }
    }).pipe(
      filter(() => this.accessToken() === token),
      tap(() => {
        this.photos.delete(me.id);
        this.user.update(user => user && { ...user, hasPhoto: false });
      })
    );
  }

  updateProfile({ firstName, lastName }: Pick<UserProfile, 'firstName' | 'lastName'>) {
    return this.putAccount<UserProfile>('/me', { firstName, lastName }).pipe(
      tap(user => this.user.set(user))
    );
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.putAccount<void>('/me/password', { currentPassword, newPassword });
  }

  private putAccount<T>(path: string, body: object) {
    const token = this.accessToken();
    if (!token || !this.currentUser) return throwError(() => new HttpErrorResponse({ status: 401 }));

    return this.http.put<T>(this.url + path, body, {
      headers: { Authorization: `Bearer ${token}` }
    }).pipe(
      // A late response must not update or log out a different session.
      filter(() => this.accessToken() === token)
    );
  }

  getAdminToken(): string | null {
    if (this.currentUser?.role === 'ADMIN') {
      return this.accessToken();
    }
    return null;
  }

  getCollaboratorToken(): string | null {
    return this.currentUser?.role === 'COLLABORATEUR' ? this.accessToken() : null;
  }

  getManagerToken(): string | null {
    return this.currentUser?.role === 'MANAGER' ? this.accessToken() : null;
  }

  logout(): void {
    this.photos.clear();
    this.accessToken.set(null);
    this.user.set(null);
    this.expiration = 0;
  }

  login(credentials: LoginCredentials): Observable<LoginResponse> {
    this.logout();
    return this.http.post<LoginResponse>(`${this.url}/login`, credentials);
  }

  confirmSession(token: string): Observable<UserProfile> {
    return this.http.get<UserProfile>(`${this.url}/me`, {
      headers: { Authorization: `Bearer ${token}` }
    }).pipe(
      tap({
        next: user => {
          const expiration = this.readExpiration(token);
          if (expiration <= Date.now() || !Object.hasOwn(ROLE_HOME, user?.role)) {
            this.logout();
            throw new Error('Session invalide.');
          }

          this.user.set(user);
          this.expiration = expiration;
          this.accessToken.set(token);
        },
        error: () => this.logout()
      })
    );
  }

  private readExpiration(token: string): number {
    try {
      const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const { exp } = JSON.parse(atob(payload));
      return typeof exp === 'number' ? exp * 1000 : 0;
    } catch {
      return 0;
    }
  }
}
