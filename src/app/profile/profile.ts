import { Avatar } from '../avatar';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators, type ValidatorFn } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, finalize, map, of, type Observable } from 'rxjs';
import { AuthService, ROLE_HOME, type Role } from '../auth.service';
import { CraService } from '../cra/cra.service';
import { HierarchyService, type HierarchyMember } from '../organization/hierarchy.service';

const passwordLength: ValidatorFn = control => {
  const value: string = control.value;
  if (!value) return null;
  if (Array.from(value).length < 8) return { tooShort: true };
  return new TextEncoder().encode(value).length > 72 ? { tooLong: true } : null;
};

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [RouterLink, ReactiveFormsModule, Avatar],
  templateUrl: './profile.html',
  styleUrls: ['../admin/admin-dashboard.css', '../admin/admin-page.css', './profile.css']
})
export class Profile {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder).nonNullable;
  get user() { return this.auth.currentUser; }
  readonly photoBusy = signal(false);
  readonly photoError = signal('');
  readonly photoNotice = signal('');

  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly changingPassword = signal(false);
  readonly showPasswords = signal(false);
  readonly saved = signal(false);
  readonly nameError = signal('');
  readonly passwordError = signal('');
  private readonly nameRules = [Validators.required, Validators.pattern(/\S/), Validators.maxLength(255)];
  readonly names = this.fb.group({
    firstName: ['', this.nameRules],
    lastName: ['', this.nameRules]
  });
  readonly passwords = this.fb.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, passwordLength]],
    confirmation: ['', Validators.required]
  }, {
    validators: group => group.value.newPassword === group.value.confirmation ? null : { mismatch: true }
  });
  readonly roleLabels: Record<Role, string> = {
    ADMIN: 'Administrateur',
    MANAGER: 'Manager',
    COLLABORATEUR: 'Collaborateur'
  };
  readonly home = this.user ? ROLE_HOME[this.user.role] : '';
  readonly showProjects = this.user?.role === 'MANAGER' || this.user?.role === 'COLLABORATEUR';

  // Undefined while loading, null when the information is unavailable.
  readonly organization = toSignal(inject(HierarchyService).load().pipe(
    map(members => this.summarize(members)),
    catchError(() => of(null))
  ));

  readonly projects = this.showProjects ? toSignal(inject(CraService).assignedProjects().pipe(
    catchError(() => of(null))
  )) : null;

  selectPhoto(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.photoBusy() || this.saving() || this.changingPassword()) return;
    this.photoNotice.set('');
    if (!file.size) return this.photoError.set('Le fichier est vide.');
    if (file.size > 2 * 1024 * 1024) return this.photoFailed(413);
    if (!['image/jpeg', 'image/png'].includes(file.type)) return this.photoFailed(415);
    this.savePhoto(this.auth.uploadPhoto(file), 'Photo enregistrée.');
  }

  deletePhoto(): void {
    if (!this.user?.hasPhoto || this.photoBusy() || this.saving() || this.changingPassword()) return;
    if (confirm('Supprimer votre photo de profil et rétablir vos initiales ?')) {
      this.savePhoto(this.auth.deletePhoto(), 'Photo supprimée.');
    }
  }

  private savePhoto(request: Observable<unknown>, message: string): void {
    this.photoBusy.set(true);
    this.photoNotice.set('');
    this.photoError.set('');
    request.pipe(finalize(() => this.photoBusy.set(false))).subscribe({
      next: () => this.photoNotice.set(message),
      error: (error: HttpErrorResponse) => this.photoFailed(error.status)
    });
  }

  photoFailed(status: number): void {
    this.photoNotice.set('');
    const messages: Record<number, string> = {
      400: 'Image invalide. Vérifiez le fichier et ses dimensions (4 096 px par côté et 12 mégapixels maximum).',
      401: 'Session expirée. Reconnectez-vous.',
      403: 'Accès à la photo non autorisé.',
      404: 'Photo indisponible. Vérifiez votre profil ou réessayez.',
      413: 'La taille de la photo ne doit pas dépasser 2 Mo.',
      415: 'Sélectionnez une image JPEG ou PNG.'
    };
    this.photoError.set(messages[status] ?? 'Impossible de traiter la photo. Réessayez dans un instant.');
  }

  editNames(open: boolean): void {
    if (!this.user || this.saving()) return;
    const { firstName, lastName } = this.user;
    this.names.reset({ firstName, lastName });
    this.saved.set(false);
    this.nameError.set('');
    this.editing.set(open);
  }

  saveNames(): void {
    if (this.saving() || this.photoBusy() || !this.editing()) return;
    this.names.markAllAsTouched();
    this.nameError.set('');
    if (this.names.invalid) return;

    const { firstName, lastName } = this.names.getRawValue();
    this.saving.set(true);
    this.auth.updateProfile({ firstName: firstName.trim(), lastName: lastName.trim() }).pipe(
      finalize(() => this.saving.set(false))
    ).subscribe({
      next: () => {
        this.editing.set(false);
        this.saved.set(true);
      },
      error: (error: HttpErrorResponse) => this.nameError.set(this.errorMessage(error))
    });
  }

  changePassword(): void {
    if (this.changingPassword() || this.photoBusy() || this.editing()) return;
    this.passwords.markAllAsTouched();
    this.passwordError.set('');
    if (this.passwords.invalid) return;

    const { currentPassword, newPassword } = this.passwords.getRawValue();
    this.changingPassword.set(true);
    this.showPasswords.set(false);
    this.auth.changePassword(currentPassword, newPassword).pipe(
      finalize(() => this.changingPassword.set(false))
    ).subscribe({
      next: () => {
        this.passwords.reset();
        this.auth.logout();
        void this.router.navigate(['/login'], { replaceUrl: true });
      },
      error: (error: HttpErrorResponse) => this.passwordError.set(this.errorMessage(error, true))
    });
  }

  private errorMessage(error: HttpErrorResponse, password = false): string {
    switch (error.status) {
      case 0: return 'Serveur inaccessible. Vérifiez votre connexion.';
      case 400:
      case 422: return password ? 'Vérifiez le mot de passe actuel et le format du nouveau.' : 'Vérifiez votre prénom et votre nom.';
      case 401: return password ? 'Vérifiez le mot de passe actuel ou reconnectez-vous.' : 'Session expirée. Reconnectez-vous.';
      case 403: return 'Modification non autorisée.';
      default: return 'Impossible d’enregistrer la modification. Réessayez dans un instant.';
    }
  }

  private summarize(members: HierarchyMember[]) {
    const me = members.find(member => member.id === this.user?.id);
    if (!me) return null;

    const manager = members.find(member => member.id === me.managerId);
    const parent = members.find(member => member.id === manager?.managerId);
    let count: number | null = null;
    if (this.user?.role === 'MANAGER') {
      count = members.filter(member => member.managerId === me.id && member.role === 'COLLABORATEUR').length;
    } else if (this.user?.role === 'COLLABORATEUR' && me.managerId != null) {
      count = members.filter(member => member.id !== me.id && member.managerId === me.managerId).length;
    }

    return {
      active: me.active,
      manager,
      parent: parent ? [parent.firstName, parent.lastName].join(' ').trim() : null,
      count
    };
  }
}
