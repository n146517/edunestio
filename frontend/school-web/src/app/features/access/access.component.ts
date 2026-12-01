import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AccessService } from './data/access.service';
import { AuthStore } from '../../core/auth/auth.store';
import { NotificationService } from '../../core/services/notification.service';
import { AccessModule, AccessRole, AccessUser } from '../../core/models/access.models';

type Tab = 'users' | 'roles';

/**
 * School admin: create logins (teacher, accountant, receptionist, ...) and decide what each person can see and do.
 * A login gets one or more roles. A role is either built-in or a custom set of permissions made here.
 * The server refuses to give anyone access the signed-in admin does not hold.
 */
@Component({
  selector: 'app-access',
  imports: [DatePipe, FormsModule],
  template: `
    <section class="ux">
      <div class="fx-head">
        <div><h1>Users &amp; Access</h1><p>Create logins for your staff and choose what each person can see and do.</p></div>
        @if (tab() === 'users') { <button type="button" class="btn btn--primary" (click)="newUser()">+ Add login</button> }
        @else { <button type="button" class="btn btn--primary" (click)="newRole()">+ Create role</button> }
      </div>

      <div class="tabs">
        <button type="button" [class.on]="tab() === 'users'" (click)="tab.set('users')">Logins</button>
        <button type="button" [class.on]="tab() === 'roles'" (click)="tab.set('roles')">Roles &amp; permissions</button>
      </div>

      @if (!loaded()) { <div class="skeleton">Loading…</div> }
      @else if (tab() === 'users') {
        <div class="card">
          <input type="search" class="search" placeholder="Search name, username or email" [ngModel]="search()" (ngModelChange)="onSearch($event)" />
          @if (users().length === 0) {
            <div class="empty"><div class="empty__ic">👥</div><h3>No logins found</h3><p>Add a login for a teacher, accountant, receptionist or anyone else who needs access.</p></div>
          } @else {
            <div class="tablewrap"><table class="tbl">
              <thead><tr><th>Name</th><th>Username</th><th>Roles</th><th>Last sign-in</th><th>Status</th><th></th></tr></thead>
              <tbody>
                @for (u of users(); track u.user_id) {
                  <tr [class.off]="!u.is_active">
                    <td><b>{{ u.full_name || u.username }}</b>@if (u.email) { <div class="muted small">{{ u.email }}</div> }</td>
                    <td>{{ u.username }}</td>
                    <td>@for (r of u.roles; track r.role_id) { <span class="chip">{{ r.name }}</span> }</td>
                    <td>{{ u.last_login_at ? (u.last_login_at | date: 'dd MMM yyyy, hh:mm a') : 'Never' }}</td>
                    <td><span class="chip" [class.chip--ok]="u.is_active">{{ u.is_active ? 'Active' : 'Disabled' }}</span></td>
                    <td class="acts">
                      <button type="button" class="btn btn--sm" (click)="editUser(u)">Edit</button>
                      <button type="button" class="btn btn--sm" (click)="askPassword(u)">Reset password</button>
                      @if (u.user_id !== me()) {
                        <button type="button" class="btn btn--sm" (click)="toggleActive(u)">{{ u.is_active ? 'Disable' : 'Enable' }}</button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table></div>
          }
        </div>
      } @else {
        <div class="roles">
          @for (r of roles(); track r.role_id) {
            <div class="card role">
              <div class="card__head">
                <div><h3>{{ r.name }}</h3><p class="muted">{{ r.description || (r.is_custom ? 'Custom role' : 'Built-in role') }}</p></div>
                <span class="chip">{{ r.is_custom ? 'Custom' : 'Built-in' }}</span>
              </div>
              <p class="muted small">{{ r.permissions.length }} permission(s) · {{ r.user_count }} login(s)</p>
              <div class="pills">
                @for (m of modulesOf(r); track m) { <span class="pill">{{ m }}</span> }
              </div>
              <div class="acts">
                <button type="button" class="btn btn--sm" (click)="editRole(r)">{{ r.is_custom ? 'Edit' : 'View' }}</button>
                @if (r.is_custom) { <button type="button" class="btn btn--sm" (click)="removeRole(r)">Delete</button> }
              </div>
            </div>
          }
        </div>
      }
    </section>

    @if (userForm(); as f) {
      <div class="modal-backdrop" (click)="userForm.set(null)">
        <form class="modal form" (click)="$event.stopPropagation()" (ngSubmit)="saveUser()">
          <h3>{{ f.userId ? 'Edit login' : 'Add login' }}</h3>
          <label>Full name<input type="text" name="fn" [(ngModel)]="f.fullName" maxlength="200" required /></label>
          <label>Username<input type="text" name="un" [(ngModel)]="f.username" maxlength="60" [disabled]="!!f.userId" required autocomplete="off" />
            @if (!f.userId) { <small class="muted">3 to 60 letters, digits or . _ @ -. Used to sign in. Must be unique across the platform.</small> }</label>
          <label>Email (optional)<input type="email" name="em" [(ngModel)]="f.email" maxlength="256" /></label>
          @if (!f.userId) {
            <label>Password<input type="password" name="pw" [(ngModel)]="f.password" minlength="8" autocomplete="new-password" required />
              <small class="muted">At least 8 characters. Share it with the person; they can sign in straight away.</small></label>
          }
          <fieldset [disabled]="f.userId === me()">
            <legend>Roles (what this person can do)</legend>
            @if (f.userId === me()) { <p class="muted small">You cannot change your own roles.</p> }
            @for (r of roles(); track r.role_id) {
              <label class="check"><input type="checkbox" [name]="'r' + r.role_id" [checked]="f.roleIds.includes(r.role_id)" (change)="toggleRole(f, r.role_id, $any($event.target).checked)" />
                <span><b>{{ r.name }}</b> <span class="muted small">{{ r.description || '' }}</span></span></label>
            }
            @if (summary(f.roleIds); as s) { <p class="hint">{{ s }}</p> }
          </fieldset>
          <div class="modal__actions">
            <button type="button" class="btn" (click)="userForm.set(null)">Cancel</button>
            <button type="submit" class="btn btn--primary" [disabled]="busy()">{{ f.userId ? 'Save' : 'Create login' }}</button>
          </div>
        </form>
      </div>
    }

    @if (roleForm(); as f) {
      <div class="modal-backdrop" (click)="roleForm.set(null)">
        <form class="modal modal--wide form" (click)="$event.stopPropagation()" (ngSubmit)="saveRole()">
          <h3>{{ f.readOnly ? f.name : (f.roleId ? 'Edit role' : 'Create role') }}</h3>
          @if (!f.readOnly) {
            <label>Role name<input type="text" name="rn" [(ngModel)]="f.name" maxlength="60" required placeholder="e.g. Front office" /></label>
            <label>Description (optional)<input type="text" name="rd" [(ngModel)]="f.description" maxlength="300" /></label>
            @if (!f.roleId) {
              <label>Start from an existing role
                <select name="base" (change)="copyFrom(f, +$any($event.target).value)">
                  <option value="0">Empty</option>
                  @for (r of roles(); track r.role_id) { <option [value]="r.role_id">{{ r.name }}</option> }
                </select></label>
            }
          }
          <div class="perms">
            @for (m of catalog(); track m.module) {
              <fieldset>
                <legend>{{ m.module }}</legend>
                @for (p of m.permissions; track p.code) {
                  <label class="check"><input type="checkbox" [name]="p.code" [disabled]="f.readOnly" [checked]="f.permissions.has(p.code)" (change)="togglePerm(f, p.code, $any($event.target).checked)" />
                    <span>{{ p.description || p.code }} <span class="muted small">({{ p.code }})</span></span></label>
                }
              </fieldset>
            }
          </div>
          <p class="hint">You can only offer permissions that you have yourself. People already holding this role get changes the next time they sign in.</p>
          <div class="modal__actions">
            <button type="button" class="btn" (click)="roleForm.set(null)">{{ f.readOnly ? 'Close' : 'Cancel' }}</button>
            @if (!f.readOnly) { <button type="submit" class="btn btn--primary" [disabled]="busy()">Save role</button> }
          </div>
        </form>
      </div>
    }

    @if (pwForm(); as f) {
      <div class="modal-backdrop" (click)="pwForm.set(null)">
        <form class="modal form" (click)="$event.stopPropagation()" (ngSubmit)="savePassword()">
          <h3>Reset password</h3>
          <p class="muted">New password for <b>{{ f.name }}</b>. Their open sessions end immediately.</p>
          <label>New password<input type="password" name="np" [(ngModel)]="f.password" minlength="8" autocomplete="new-password" required /></label>
          <div class="modal__actions">
            <button type="button" class="btn" (click)="pwForm.set(null)">Cancel</button>
            <button type="submit" class="btn btn--primary" [disabled]="busy()">Change password</button>
          </div>
        </form>
      </div>
    }
  `,
  styles: `
    .search { width: 100%; max-width: 360px; margin-bottom: .8rem; }
    .acts { display: flex; gap: .4rem; flex-wrap: wrap; }
    .small { font-size: .78rem; }
    tr.off td { opacity: .6; }
    .chip { margin-right: .25rem; }
    .chip--ok { background: #ecfdf3; color: #067647; }
    .roles { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 1rem; }
    .role { margin-bottom: 0; display: flex; flex-direction: column; gap: .4rem; }
    .pills { display: flex; flex-wrap: wrap; gap: .3rem; }
    .pill { background: #f1f5f9; border-radius: 999px; font-size: .72rem; padding: .1rem .55rem; color: #475467; }
    .modal--wide { max-width: 760px; width: 94vw; max-height: 90vh; overflow: auto; }
    .modal { max-height: 90vh; overflow: auto; }
    fieldset { border: 1px solid #eef1f5; border-radius: 12px; padding: .6rem .8rem; margin: 0; }
    legend { font-weight: 700; font-size: .82rem; padding: 0 .4rem; }
    .perms { display: grid; gap: .7rem; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); }
    .check { display: flex; gap: .5rem; align-items: flex-start; padding: .15rem 0; }
    .check input { margin-top: .2rem; width: auto; }
    .hint { font-size: .8rem; color: #667085; }
  `
})
export class AccessComponent {
  private readonly api = inject(AccessService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthStore);

  protected readonly tab = signal<Tab>('users');
  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly users = signal<AccessUser[]>([]);
  protected readonly roles = signal<AccessRole[]>([]);
  protected readonly catalog = signal<AccessModule[]>([]);
  protected readonly search = signal('');
  protected readonly me = computed(() => this.auth.userId());

  protected readonly userForm = signal<{ userId: number | null; fullName: string; username: string; email: string; password: string; roleIds: number[] } | null>(null);
  protected readonly roleForm = signal<{ roleId: number | null; name: string; description: string; permissions: Set<string>; readOnly: boolean } | null>(null);
  protected readonly pwForm = signal<{ userId: number; name: string; password: string } | null>(null);

  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.api.catalog().subscribe({ next: (c) => this.catalog.set(c) });
    this.api.roles().subscribe({ next: (r) => { this.roles.set(r); this.loadUsers(true); }, error: () => this.loaded.set(true) });
  }

  private loadUsers(first = false): void {
    this.api.users(this.search()).subscribe({
      next: (u) => { this.users.set(u); if (first) this.loaded.set(true); },
      error: () => { if (first) this.loaded.set(true); }
    });
  }
  private loadRoles(): void { this.api.roles().subscribe({ next: (r) => this.roles.set(r) }); }

  protected onSearch(v: string): void {
    this.search.set(v);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.loadUsers(), 300);
  }

  /** Short list of the modules a role touches, for the card. */
  protected modulesOf(r: AccessRole): string[] {
    const byCode = new Map<string, string>();
    for (const m of this.catalog()) for (const p of m.permissions) byCode.set(p.code, m.module);
    const set = new Set<string>();
    for (const c of r.permissions) set.add(byCode.get(c) ?? c.split('.')[0]);
    return [...set].sort();
  }

  /** Plain-language reminder of what the chosen roles add up to. */
  protected summary(roleIds: number[]): string {
    if (!roleIds.length) return '';
    const mods = new Set<string>();
    for (const r of this.roles()) if (roleIds.includes(r.role_id)) for (const m of this.modulesOf(r)) mods.add(m);
    return mods.size ? `This person will see: ${[...mods].join(', ')}.` : '';
  }

  // ---- logins ----
  protected newUser(): void { this.userForm.set({ userId: null, fullName: '', username: '', email: '', password: '', roleIds: [] }); }
  protected editUser(u: AccessUser): void {
    this.userForm.set({ userId: u.user_id, fullName: u.full_name ?? '', username: u.username, email: u.email ?? '', password: '', roleIds: u.roles.map((r) => r.role_id) });
  }
  protected toggleRole(f: { roleIds: number[] }, id: number, on: boolean): void {
    f.roleIds = on ? [...new Set([...f.roleIds, id])] : f.roleIds.filter((x) => x !== id);
    this.userForm.update((v) => (v ? { ...v } : v));
  }
  protected saveUser(): void {
    const f = this.userForm();
    if (!f || this.busy()) return;
    if (!f.roleIds.length && f.userId !== this.me()) { this.notify.error('Choose at least one role.'); return; }
    this.busy.set(true);
    this.api.saveUser(f.userId, {
      username: f.userId ? undefined : f.username.trim(), fullName: f.fullName.trim(), email: f.email.trim() || null,
      password: f.userId ? undefined : f.password, roleIds: f.roleIds
    }).subscribe({
      next: () => { this.busy.set(false); this.notify.success(f.userId ? 'Login saved. New access applies the next time this person signs in.' : 'Login created.'); this.userForm.set(null); this.loadUsers(); this.loadRoles(); },
      error: () => this.busy.set(false)
    });
  }
  protected toggleActive(u: AccessUser): void {
    const to = !u.is_active;
    if (!to && !confirm(`Disable ${u.full_name || u.username}? They will be signed out and cannot sign in until you enable the login again.`)) return;
    this.api.setActive(u.user_id, to).subscribe({ next: () => { this.notify.success(to ? 'Login enabled.' : 'Login disabled.'); this.loadUsers(); } });
  }
  protected askPassword(u: AccessUser): void { this.pwForm.set({ userId: u.user_id, name: u.full_name || u.username, password: '' }); }
  protected savePassword(): void {
    const f = this.pwForm();
    if (!f || this.busy()) return;
    this.busy.set(true);
    this.api.resetPassword(f.userId, f.password).subscribe({
      next: () => { this.busy.set(false); this.notify.success('Password changed.'); this.pwForm.set(null); },
      error: () => this.busy.set(false)
    });
  }

  // ---- roles ----
  protected newRole(): void { this.roleForm.set({ roleId: null, name: '', description: '', permissions: new Set(), readOnly: false }); }
  protected editRole(r: AccessRole): void {
    this.roleForm.set({ roleId: r.role_id, name: r.name, description: r.description ?? '', permissions: new Set(r.permissions), readOnly: !r.is_custom });
  }
  protected copyFrom(f: { permissions: Set<string> }, roleId: number): void {
    const r = this.roles().find((x) => x.role_id === roleId);
    f.permissions = new Set(r?.permissions ?? []);
    this.roleForm.update((v) => (v ? { ...v } : v));
  }
  protected togglePerm(f: { permissions: Set<string> }, code: string, on: boolean): void {
    const next = new Set(f.permissions);
    if (on) next.add(code); else next.delete(code);
    f.permissions = next;
  }
  protected saveRole(): void {
    const f = this.roleForm();
    if (!f || f.readOnly || this.busy()) return;
    if (!f.permissions.size) { this.notify.error('Choose at least one permission.'); return; }
    this.busy.set(true);
    this.api.saveRole(f.roleId, { name: f.name.trim(), description: f.description.trim() || null, permissions: [...f.permissions] }).subscribe({
      next: () => { this.busy.set(false); this.notify.success('Role saved.'); this.roleForm.set(null); this.loadRoles(); this.loadUsers(); },
      error: () => this.busy.set(false)
    });
  }
  protected removeRole(r: AccessRole): void {
    if (!confirm(`Delete the role "${r.name}"?`)) return;
    this.api.deleteRole(r.role_id).subscribe({ next: () => { this.notify.success('Role deleted.'); this.loadRoles(); } });
  }
}
