import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';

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
    role: 'ADMIN' | 'MANAGER' | 'COLLABORATEUR';
  };
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly accessToken = signal<string | null>(null);

  login(credentials: LoginCredentials): Observable<LoginResponse> {
    this.accessToken.set(null);
    return this.http.post<LoginResponse>('http://localhost:8081/api/auth/login', credentials).pipe(
      tap(response => this.accessToken.set(response.accessToken))
    );
  }
}
