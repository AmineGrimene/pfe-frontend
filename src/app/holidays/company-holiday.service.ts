import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { throwError } from 'rxjs';
import { API_URL } from '../api-url';
import { AuthService } from '../auth.service';

export interface HolidayInput {
  holidayDate: string;
  name: string;
}

export interface CompanyHoliday extends HolidayInput {
  id: number;
}

@Injectable({ providedIn: 'root' })
export class CompanyHolidayService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly adminUrl = API_URL + '/admin/calendar/holidays';

  getByYear(year: number) {
    return this.request<CompanyHoliday[]>('GET', API_URL + '/calendar/holidays?year=' + year);
  }

  create(input: HolidayInput) {
    return this.request<CompanyHoliday>('POST', this.adminUrl, input);
  }

  update(id: number, input: HolidayInput) {
    return this.request<CompanyHoliday>('PUT', this.adminUrl + '/' + id, input);
  }

  delete(id: number) {
    return this.request<void>('DELETE', this.adminUrl + '/' + id);
  }

  private request<T>(method: string, url: string, body?: HolidayInput) {
    const token = this.auth.getAdminToken() ?? (method === 'GET'
      ? this.auth.getCollaboratorToken() ?? this.auth.getManagerToken() : null);
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));
    return this.http.request<T>(method, url, { body, headers: { Authorization: 'Bearer ' + token } });
  }
}
