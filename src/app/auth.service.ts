import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';

export type Role = 'ADMIN' | 'MANAGER' | 'COLLABORATEUR';

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: {
    id: number;
    firstName: string;
    lastName: string;
    email: string;
    role: Role;
  };
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly accessToken = signal<string | null>(null);
  private user: LoginResponse['user'] | null = null;
  private expiration = 0;

  get expiresAt(): number {
    return this.expiration;
  }

  get currentUserId(): number | null {
    return this.user?.id ?? null;
  }

  getAdminToken(): string | null {
    if (this.user?.role === 'ADMIN' && this.expiration > Date.now()) {
      return this.accessToken();
    }
    return null;
  }

  logout(): void {
    this.accessToken.set(null);
    this.user = null;
    this.expiration = 0;
  }

  login(credentials: LoginCredentials): Observable<LoginResponse> {
    this.logout();
    return this.http.post<LoginResponse>('http://localhost:8081/api/auth/login', credentials).pipe(
      tap(response => {
        this.accessToken.set(response.accessToken);
        this.user = response.user;
        this.expiration = this.readExpiration(response.accessToken);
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
