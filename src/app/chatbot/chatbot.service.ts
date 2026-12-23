import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { throwError } from 'rxjs';
import { API_URL } from '../api-url';
import { AuthService } from '../auth.service';

interface ChatResponse {
  answer: string;
  category: string;
  sources: string[];
  conversationId: string;
}

@Injectable({ providedIn: 'root' })
export class ChatbotService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  send(message: string, conversationId?: string) {
    const token = this.auth.getCollaboratorToken() ?? this.auth.getManagerToken() ?? this.auth.getAdminToken();
    if (!token) return throwError(() => new HttpErrorResponse({ status: 401 }));
    return this.http.post<ChatResponse>(`${API_URL}/chatbot/messages`,
      conversationId ? { message, conversationId } : { message },
      { headers: { Authorization: `Bearer ${token}` } });
  }
}
