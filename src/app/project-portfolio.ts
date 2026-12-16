import { Avatar } from './avatar';
import { Component, computed, DestroyRef, inject, input, OnInit, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, finalize, forkJoin, from, map, mergeMap, of, throwError } from 'rxjs';
import { CatalogService, type CatalogItem } from './admin/catalog.service';
import { matchesSearch, searchTerms } from './admin/list-search';
import { AuthService } from './auth.service';
import { ManagerService } from './manager/manager.service';
import { HierarchyService, type HierarchyMember } from './organization/hierarchy.service';

interface ProjectRow {
  project: CatalogItem;
  members: HierarchyMember[];
}

@Component({
  selector: 'app-project-portfolio',
  imports: [RouterLink, Avatar],
  templateUrl: './project-portfolio.html',
  styleUrls: ['./admin/admin-page.css', './project-portfolio.css']
})
export class ProjectPortfolio implements OnInit {
  readonly users = input<HierarchyMember[]>();
  readonly projects = input<CatalogItem[]>([]);
  readonly expired = output<void>();
  private readonly catalog = inject(CatalogService);
  private readonly manager = inject(ManagerService);
  private readonly hierarchy = inject(HierarchyService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly members = signal<HierarchyMember[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly query = signal('');
  readonly initialized = signal(false);
  private readonly assignments = signal(new Map<number, CatalogItem[]>());
  readonly pending = computed(() => this.members().filter(m => !this.assignments().has(m.id)));
  readonly verified = computed(() => this.assignments().size);
  readonly complete = computed(() => this.initialized() && !this.error() && !this.pending().length && !this.busy());
  readonly processed = signal(0);
  readonly active = computed(() => this.members().filter(m => m.active));
  readonly managers = computed(() => this.active().filter(m => m.role === 'MANAGER'));
  readonly collaborators = computed(() => this.active().filter(m => m.role === 'COLLABORATEUR'));
  readonly total = computed(() => Array.from(this.assignments().values())
    .reduce((sum, projects) => sum + projects.length, 0));

  readonly rows = computed(() => {
    const rows = new Map<number, ProjectRow>();
    for (const project of this.projects()) {
      if (project.active) rows.set(project.id, { project, members: [] });
    }
    for (const member of this.members()) {
      for (const project of this.assignments().get(member.id) ?? []) {
        if (!this.users() && !rows.has(project.id)) {
          rows.set(project.id, { project, members: [] });
        }
        rows.get(project.id)?.members.push(member);
      }
    }
    return Array.from(rows.values(), row => ({ ...row, managers: row.members.filter(m => m.role === 'MANAGER').length })).sort((a, b) => a.project.name.localeCompare(b.project.name, 'fr'));
  });

  readonly filtered = computed(() => {
    const terms = searchTerms(this.query());
    return this.rows().filter(row => matchesSearch(terms,
      [row.project.name, ...row.members.map(m => this.name(m))].join(' ')));
  });

  readonly unassigned = computed(() => (this.users() ? this.collaborators() : this.members())
    .filter(m => this.assignments().get(m.id)?.length === 0));

  readonly alerts = computed(() => {
    const reports = new Set(this.users()?.map(m => m.managerId));
    return [
      { label: 'Collaborateurs actifs sans projet', names: this.unassigned().map(m => this.name(m)), ready: this.complete() },
      { label: 'Collaborateurs actifs sans manager', names: this.collaborators().filter(m => m.managerId === null).map(m => this.name(m)), ready: true },
      { label: 'Projets actifs sans membre', names: this.rows().filter(r => !r.members.length).map(r => r.project.name), ready: this.complete() },
      { label: 'Managers actifs sans membre direct', names: this.managers().filter(m => !reports.has(m.id)).map(m => this.name(m)), ready: true }
    ];
  });

  name(member: HierarchyMember): string {
    return member.firstName + ' ' + member.lastName;
  }

  ngOnInit(): void {
    const users = this.users();
    if (users) {
      this.start(users);
      return;
    }
    this.loadTeam();
  }

  loadTeam(): void {
    this.busy.set(true);
    this.error.set('');
    const managerId = this.auth.currentUserId;
    forkJoin({ team: this.manager.users(), hierarchy: this.hierarchy.load() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ team, hierarchy }) => {
          const allowed = new Set(team.map(m => m.id));
          this.busy.set(false);
          this.start(hierarchy.filter(m => managerId != null && m.managerId === managerId && allowed.has(m.id)));
          if (this.members().length !== allowed.size) this.scopeLimited.set(true);
        },
        error: error => {
          this.busy.set(false);
          this.error.set('Impossible de vérifier les rattachements de votre équipe.');
          if (error.status === 401) this.expired.emit();
        }
      });
  }

  readonly scopeLimited = signal(false);

  private start(users: HierarchyMember[]): void {
    this.members.set(users.filter(m => m.role === 'MANAGER' || m.role === 'COLLABORATEUR'));
    this.initialized.set(true);
    this.loadAssignments();
  }

  private loadAssignments(): void {
    const remaining = this.pending();
    if (this.busy() || !remaining.length) return;
    this.busy.set(true);
    from(remaining).pipe(
      mergeMap(member => this.catalog.assignedProjects(member.id).pipe(
        map(projects => ({ id: member.id, projects })),
        catchError(error => error.status === 401 ? throwError(() => error) : of({ id: member.id, projects: null }))
      ), 4),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.busy.set(false))
    ).subscribe({
      next: ({ id, projects }) => {
        this.processed.update(count => count + 1);
        if (projects) this.assignments.update(data => new Map(data).set(id, projects));
        else this.error.set('Certaines affectations sont indisponibles ou leur accès est refusé.');
      },
      error: () => this.expired.emit()
    });
  }

  retryFailed(): void {
    this.processed.set(this.verified());
    this.error.set('');
    this.loadAssignments();
  }
}
