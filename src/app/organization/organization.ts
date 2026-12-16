import { Avatar } from '../avatar';
import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, map, of, startWith, Subject, switchMap } from 'rxjs';
import { AuthService, type Role } from '../auth.service';
import { HierarchyService, type HierarchyMember } from './hierarchy.service';

interface Branch extends HierarchyMember {
  mailto: string | null;
  children: Branch[];
  directCount: number;
}

function contactLink(email: HierarchyMember['email']): string | null {
  if (typeof email !== 'string') return null;
  const address = email.trim();
  const [local, domain, extra] = address.split('@');
  if (!local || !domain || extra !== undefined || address.length > 254 || local.length > 64) return null;
  const atom = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i;
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  if (!local.split('.').every(part => atom.test(part)) ||
      !domain.includes('.') || !domain.split('.').every(part => label.test(part))) return null;
  return 'mailto:' + encodeURIComponent(local) + '@' + domain;
}

function buildTree(members: HierarchyMember[]): Branch[] {
  const nodes = new Map<number, Branch>();
  for (const member of members) {
    nodes.set(member.id, { ...member, mailto: contactLink(member.email), children: [], directCount: 0 });
  }

  const roots: Branch[] = [];
  for (const node of nodes.values()) {
    // A parent outside the returned scope is never fetched.
    const parent = node.managerId === null ? undefined : nodes.get(node.managerId);
    if (parent) {
      parent.children.push(node);
      parent.directCount++;
    } else {
      roots.push(node);
    }
  }

  // A cycle has no reachable root. Never present an incomplete tree as complete.
  const reachable = [...roots];
  for (const node of reachable) reachable.push(...node.children);
  if (reachable.length !== members.length) throw new Error('Hiérarchie incohérente');
  return roots;
}

function normalize(value: string): string {
  return value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

@Component({
  selector: 'app-organization',
  standalone: true,
  imports: [NgTemplateOutlet, Avatar],
  templateUrl: './organization.html',
  styleUrls: ['../admin/admin-dashboard.css', '../admin/admin-page.css', './organization.css']
})
export class Organization {
  private readonly service = inject(HierarchyService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly user = this.auth.currentUser;
  private readonly roles: Record<Role, string> = {
    ADMIN: 'Administrateur', MANAGER: 'Manager', COLLABORATEUR: 'Collaborateur'
  };
  readonly titles: Record<Role, string> = {
    ADMIN: 'Organigramme global', MANAGER: 'Mon équipe', COLLABORATEUR: 'Mon équipe directe'
  };
  readonly query = signal('');
  private readonly expanded = signal(new Map<number, boolean>());
  readonly retry = new Subject<void>();

  readonly state = toSignal(this.retry.pipe(
    startWith(undefined),
    switchMap(() => this.service.load().pipe(
      map(members => ({ kind: 'ready' as const, roots: buildTree(members), total: members.length })),
      startWith({ kind: 'loading' as const }),
      catchError(error => of({ kind: 'error' as const, message: this.errorMessage(error) }))
    ))
  ), { requireSync: true });

  readonly chart = computed(() => {
    const state = this.state();
    if (state.kind !== 'ready') return null;
    const terms = normalize(this.query()).split(/\s+/).filter(Boolean);
    const expanded = this.expanded();
    const overview = this.user?.role === 'ADMIN';
    let visible = 0;

    // Search keeps ancestors visible without changing the user's collapsed branches.
    function visit(node: Branch): Branch | null {
      const children: Branch[] = [];
      const open = expanded.get(node.id);
      for (const child of node.children) {
        // Initially keep the management chain, even in teams with mixed roles.
        const show = open ?? (!overview || child.role === 'MANAGER' || child.directCount > 0);
        if (!terms.length && !show) continue;
        const result = visit(child);
        if (result) children.push(result);
      }
      const name = normalize(node.firstName + ' ' + node.lastName);
      if (!children.length && !terms.every(term => name.includes(term))) return null;
      visible++;
      return { ...node, children };
    }

    const trees = [];
    const admins: Branch[] = [];
    const independent: Branch[] = [];
    for (const root of state.roots) {
      const node = visit(root);
      if (!node) continue;
      if (this.user?.role === 'ADMIN' && node.managerId === null && !node.directCount) {
        if (node.role === 'ADMIN') admins.push(node);
        else independent.push(node);
      } else {
        // Keep each subtree together in one of at most three columns.
        const columns: Branch[][] = [];
        node.children.forEach((child, index) => {
          const column = index % 3;
          (columns[column] ??= []).push(child);
        });
        trees.push({ node, columns });
      }
    }
    return { trees, admins, independent, visible, searching: terms.length > 0 };
  });

  roleLabel(role: Role): string {
    return this.roles[role];
  }

  toggle(node: Branch): void {
    const next = new Map(this.expanded());
    next.set(node.id, node.children.length < node.directCount);
    this.expanded.set(next);
  }

  setAll(open: boolean): void {
    const state = this.state();
    if (state.kind !== 'ready') return;
    const next = new Map<number, boolean>();
    function apply(node: Branch): void {
      if (!node.directCount) return;
      next.set(node.id, open);
      node.children.forEach(apply);
    }
    state.roots.forEach(apply);
    this.expanded.set(next);
  }

  private errorMessage(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) return 'Les liens hiérarchiques sont incohérents.';
    if (error.status === 401) {
      this.auth.logout();
      void this.router.navigate(['/login'], { replaceUrl: true, state: { sessionExpired: true } });
      return 'Votre session a expiré.';
    }
    if (error.status === 403) return 'Vous n’avez pas accès à cette organisation.';
    if (error.status === 0) return 'Impossible de joindre le serveur.';
    return 'Impossible de charger l’organisation.';
  }
}
