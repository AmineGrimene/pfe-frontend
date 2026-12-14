import { Component, inject } from '@angular/core';
import { AuthService, type Role } from '../auth.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  templateUrl: './profile.html',
  styleUrls: ['../admin/admin-dashboard.css', '../admin/admin-page.css', './profile.css']
})
export class Profile {
  readonly user = inject(AuthService).currentUser;
  readonly initials = (this.user?.firstName.charAt(0) ?? '') + (this.user?.lastName.charAt(0) ?? '');
  readonly roleLabels: Record<Role, string> = {
    ADMIN: 'Administrateur',
    MANAGER: 'Manager',
    COLLABORATEUR: 'Collaborateur'
  };
}
