import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { forkJoin, throwError } from 'rxjs';
import { API_URL } from '../api-url';
import { AuthService } from '../auth.service';

export const leaveTypes = {
  ANNUEL: 'Congé annuel',
  EXCEPTIONNEL: 'Congé exceptionnel',
  SANS_SOLDE: 'Congé sans solde'
};
export const statusLabels = {
  EN_ATTENTE: 'En attente', APPROUVEE: 'Approuvée', REFUSEE: 'Refusée', ANNULEE: 'Annulée'
};

export interface LeaveInput {
  leaveType: keyof typeof leaveTypes;
  durationType: 'JOURNEE_COMPLETE' | 'DEMI_JOURNEE';
  startDate: string;
  endDate: string;
  comment: string | null;
}

export interface LeaveRequest extends LeaveInput {
  id: number;
  firstName: string;
  lastName: string;
  dayCount: number;
  status: keyof typeof statusLabels;
  rejectionReason: string | null;
}

interface Balance {
  year: number;
  allocatedDays: number;
  usedDays: number;
  reservedDays: number;
  remainingDays: number;
  availableDays: number;
  closed: boolean;
}

interface Summary {
  year: number;
  allocatedDays: number;
  usedDays: number;
  expiredDays: number;
  closed: boolean;
  message: string | null;
}

export interface PersonalLeaves {
  balance: Balance;
  summary: Summary;
  history: LeaveRequest[];
}

export interface EmployeeBalance {
  userId: number;
  firstName: string;
  lastName: string;
  balance: Balance;
}

export function leaveError(error: HttpErrorResponse): string {
  return error.error?.message || 'Impossible de traiter la demande. Veuillez réessayer.';
}

@Injectable({ providedIn: 'root' })
export class LeaveService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  private request<T>(method: string, path: string, body?: object) {
    const token = this.auth.getCollaboratorToken() ?? this.auth.getManagerToken() ?? this.auth.getAdminToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));
    return this.http.request<T>(method, API_URL + path, {
      body, headers: { Authorization: 'Bearer ' + token }
    });
  }

  balance(year: number) {
    return this.request<Balance>('GET', '/leaves/balance?year=' + year);
  }

  myRequests() {
    return this.request<LeaveRequest[]>('GET', '/leaves/me');
  }

  mine(year: number) {
    return forkJoin({
      balance: this.balance(year),
      summary: this.request<Summary>('GET', '/leaves/balance/summary?year=' + year),
      history: this.myRequests()
    });
  }

  create(input: LeaveInput) {
    return this.request<LeaveRequest>('POST', '/leaves', input);
  }

  cancel(id: number) {
    return this.request<LeaveRequest>('POST', '/leaves/' + id + '/cancel');
  }

  pending() {
    return this.request<LeaveRequest[]>('GET', '/manager/leaves/pending');
  }

  teamHistory() {
    return this.request<LeaveRequest[]>('GET', '/manager/leaves/history');
  }

  approve(id: number) {
    return this.request<LeaveRequest>('POST', '/manager/leaves/' + id + '/approve');
  }

  reject(id: number, reason: string) {
    return this.request<LeaveRequest>('POST', '/manager/leaves/' + id + '/reject', { reason });
  }

  balances(year: number) {
    return this.request<EmployeeBalance[]>('GET', '/admin/leaves/balances?year=' + year);
  }

  allocate(userId: number, year: number, allocatedDays: number) {
    return this.request<Balance>('PUT', '/admin/leaves/balances/' + userId + '/' + year, { allocatedDays });
  }
}
