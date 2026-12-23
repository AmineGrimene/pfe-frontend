import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { afterEveryRender, afterNextRender, Component, DestroyRef, effect, ElementRef, inject, Injector, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, Subject, takeUntil } from 'rxjs';
import { ChatbotService } from './chatbot.service';
import { AuthService, type Role } from '../auth.service';

const QUESTIONS: Record<Role, string[]> = {
  COLLABORATEUR: [
    'Comment préremplir mon CRA ?',
    'Comment déclarer deux activités le même jour ?',
    'Comment soumettre mon CRA ?'
  ],
  MANAGER: [
    'Où voir les CRA en attente de validation ?',
    'Comment rejeter un CRA avec un motif ?',
    'Comment suivre les congés de mon équipe ?'
  ],
  ADMIN: [
    'Comment créer un compte collaborateur ?',
    'Comment affecter un projet à un collaborateur ?',
    'Comment ajouter un jour férié au calendrier ?'
  ]
};

interface ChatMessage {
  author: 'Vous' | 'Assistant';
  text: string;
  sources?: string[];
}

@Component({
  selector: 'app-chatbot',
  imports: [NgTemplateOutlet],
  templateUrl: './chatbot.html',
  styleUrl: './chatbot.css'
})
export class Chatbot {
  private readonly role = inject(AuthService).currentUser?.role;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly questions = this.role ? QUESTIONS[this.role] : [];
  private readonly service = inject(ChatbotService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly reset = new Subject<void>();
  private readonly history = viewChild<ElementRef<HTMLElement>>('history');
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');
  private conversationId?: string;

  readonly sessionExpired = output<void>();
  readonly open = signal(false);
  readonly messages = signal<ChatMessage[]>([]);
  readonly draft = signal('');
  readonly pending = signal(false);
  readonly error = signal('');

  constructor() {
    afterEveryRender(() => this.positionLauncher());
    const reposition = () => this.positionLauncher();
    window.addEventListener('scroll', reposition, { passive: true });
    window.addEventListener('resize', reposition);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('scroll', reposition);
      window.removeEventListener('resize', reposition);
    });

    // Le clavier peut réduire la zone visible sans changer la hauteur CSS du navigateur.
    effect(onCleanup => {
      if (!this.open() || !window.visualViewport) return;
      const viewport = window.visualViewport;
      const style = this.host.nativeElement.style;
      const resize = () => {
        style.setProperty('--visible', viewport.height + 'px');
        style.setProperty('--inset', Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + 'px');
      };
      resize();
      viewport.addEventListener('resize', resize);
      viewport.addEventListener('scroll', resize);
      onCleanup(() => {
        viewport.removeEventListener('resize', resize);
        viewport.removeEventListener('scroll', resize);
        style.removeProperty('--visible');
        style.removeProperty('--inset');
      });
    });
  }

  // Seul le bouton est décalé, la position de référence de son conteneur reste fixe.
  private positionLauncher(): void {
    if (this.open()) return;
    const host = this.host.nativeElement;
    const cra = host.parentElement?.querySelector('app-cra');
    if (!cra) {
      host.style.removeProperty('--shift');
      return;
    }
    const anchor = host.getBoundingClientRect();
    const controls = Array.from(cra.querySelectorAll('button, select, input, textarea'))
      .map(control => control.getBoundingClientRect())
      .filter(rect => rect.right > anchor.left - 6 && rect.left < anchor.right && rect.height)
      .sort((a, b) => b.top - a.top);
    let bottom = anchor.bottom;
    for (const rect of controls) {
      if (rect.top < bottom && rect.bottom > bottom - anchor.height) bottom = rect.top - 6;
    }
    const shift = bottom > anchor.height + 8 ? bottom - anchor.bottom : 0;
    if (host.style.getPropertyValue('--shift') !== shift + 'px') {
      host.style.setProperty('--shift', shift + 'px');
    }
  }

  show(): void {
    this.open.set(true);
    this.scroll(window.matchMedia('(pointer: fine)').matches);
  }

  close(launcher: HTMLButtonElement): void {
    this.open.set(false);
    afterNextRender(() => launcher.focus({ preventScroll: true }), { injector: this.injector });
  }

  restart(): void {
    this.reset.next();
    this.conversationId = undefined;
    this.messages.set([]);
    this.error.set('');
    this.draft.set('');
    this.field()?.nativeElement.focus();
  }

  onKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      this.send();
    }
  }

  send(): void {
    const message = this.draft().trim();
    if (!message || this.pending()) return;
    this.error.set('');
    this.pending.set(true);
    this.draft.set('');
    this.messages.update(items => [...items, { author: 'Vous', text: message }]);
    this.scroll(true);
    this.service.send(message, this.conversationId).pipe(
      takeUntil(this.reset),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.pending.set(false))
    ).subscribe({
      next: response => {
        if (!response?.answer?.trim()) {
          this.restore(message, 'Réponse vide. Réessayez dans un instant.');
          return;
        }
        this.conversationId = response.conversationId;
        this.messages.update(items => [...items, {
          author: 'Assistant', text: response.answer, sources: response.sources
        }]);
        this.scroll();
      },
      error: (failure: HttpErrorResponse) => {
        if (failure.status === 401) {
          this.sessionExpired.emit();
          return;
        }
        const detail = [failure.error?.code, failure.error?.message, failure.error?.detail, failure.error]
          .filter(value => typeof value === 'string').join(' ');
        if (this.conversationId && (failure.status === 404 || failure.status === 410 ||
            (/conversation/i.test(detail) && /expir|introuvable|not.found/i.test(detail)))) {
          this.conversationId = undefined;
          this.messages.set([]);
          this.draft.set(message);
          this.error.set('Conversation expirée. Renvoyez votre question pour en démarrer une nouvelle.');
          this.scroll();
          return;
        }
        const errors: Record<number, string> = {
          0: 'Connexion impossible. Vérifiez votre réseau puis réessayez.',
          403: 'Vous n’avez pas accès à cet assistant.',
          429: 'Trop de demandes. Patientez avant de réessayer.',
          503: 'L’assistant est temporairement indisponible. Réessayez dans un instant.'
        };
        this.restore(message, errors[failure.status] ?? 'Envoi impossible. Vérifiez votre question puis réessayez.');
      }
    });
  }

  private restore(message: string, error: string): void {
    this.messages.update(items => items.slice(0, -1));
    this.draft.set(message);
    this.error.set(error);
    this.scroll();
  }

  private scroll(focus = false): void {
    afterNextRender(() => {
      if (focus) this.field()?.nativeElement.focus({ preventScroll: true });
      const history = this.history()?.nativeElement;
      if (history) history.scrollTop = history.scrollHeight;
    }, { injector: this.injector });
  }
}
