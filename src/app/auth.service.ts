import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';

export type Role = 'ADMIN' | 'MANAGER' | 'COLLABORATEUR';

export const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/admin/users',
  MANAGER: '/manager',
  COLLABORATEUR: '/collaborateur'
};

export interface UserProfile {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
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
  private readonly url = 'http://localhost:8081/api/auth';
  private readonly accessToken = signal<string | null>(null);
  private user: UserProfile | null = null;
  private expiration = 0;

  get expiresAt(): number {
    return this.expiration;
  }

  get currentUserId(): number | null {
    return this.user?.id ?? null;
  }

  get currentUser(): UserProfile | null {
    return this.accessToken() && this.expiration > Date.now() ? this.user : null;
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
    this.accessToken.set(null);
    this.user = null;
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

          this.user = user;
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
