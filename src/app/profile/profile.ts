import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService, ROLE_HOME, type Role } from '../auth.service';
import { CraService } from '../cra/cra.service';
import { HierarchyService, type HierarchyMember } from '../organization/hierarchy.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './profile.html',
  styleUrls: ['../admin/admin-dashboard.css', '../admin/admin-page.css', './profile.css']
})
export class Profile {
  readonly user = inject(AuthService).currentUser;
  readonly initials = this.user
    ? (this.user.firstName.trim().charAt(0) + this.user.lastName.trim().charAt(0)).toUpperCase()
    : '';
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
      manager: manager ? [manager.firstName, manager.lastName].join(' ').trim() : null,
      parent: parent ? [parent.firstName, parent.lastName].join(' ').trim() : null,
      count
    };
  }
}
