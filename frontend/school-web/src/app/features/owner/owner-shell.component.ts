import { Component, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { AuthStore } from '../../core/auth/auth.store';
import { OwnerService } from './data/owner.service';
import { SchoolRow } from '../../core/models/billing.models';

/** Layout of the owner portal: sidebar navigation, notification bell with unread count, sign out. */
@Component({
  selector: 'app-owner-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="os">
      <header class="os__top">
        <button type="button" class="os__burger" (click)="open.set(!open())" aria-label="Menu">&#9776;</button>
        <img src="logo-mark.svg" alt="" width="22" height="22" />
        <b>EduNestIO</b><span class="os__tag">Owner portal</span>
        <span class="os__sp"></span>
        <a routerLink="/owner/inbox" class="os__bell" aria-label="Notifications">🔔 @if (unread() > 0) { <i>{{ unread() > 99 ? '99+' : unread() }}</i> }</a>
        <label class="os__school" title="Open a school's portal as its admin">
          <select [value]="''" (change)="openSchool($any($event.target).value)" [disabled]="switching()">
            <option value="" disabled selected>{{ switching() ? 'Opening…' : 'Open school portal…' }}</option>
            @for (s of schools(); track s.tenant_id) { <option [value]="s.tenant_id">{{ s.name }}{{ s.tenant_status === 'Suspended' ? ' (disabled)' : '' }}</option> }
          </select>
        </label>        <span class="os__who">{{ store.fullName() ?? store.username() }}</span>
        <button type="button" class="os__out" (click)="logout()">Sign out</button>
      </header>
      <div class="os__body">
        <nav class="os__nav" [class.open]="open()" (click)="open.set(false)">
          <a routerLink="/owner/dashboard" routerLinkActive="on">📊 Dashboard</a>
          <a routerLink="/owner/schools" routerLinkActive="on">🏫 Schools</a>
          <a routerLink="/owner/plans" routerLinkActive="on">🏷️ Plans</a>
          <a routerLink="/owner/billing" routerLinkActive="on">💳 Invoices &amp; payments</a>
          <a routerLink="/owner/inbox" routerLinkActive="on">🔔 Notifications @if (unread() > 0) { <i class="os__n">{{ unread() }}</i> }</a>
        </nav>
        <main class="os__main"><router-outlet /></main>
      </div>
    </div>
  `,
  styles: `
    .os { min-height: 100vh; background: #f5f7fb; }
    .os__top { position: sticky; top: 0; z-index: 50; display: flex; align-items: center; gap: .5rem; padding: .4rem .9rem; font-size: .85rem; background: linear-gradient(90deg, #052e16, #14532d); color: #fff; }
    .os__tag { background: rgba(255,255,255,.16); border-radius: 999px; padding: .1rem .6rem; font-size: .7rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
    .os__school select { background: rgba(255,255,255,.12); color: #fff; border: 1px solid rgba(255,255,255,.3); border-radius: 10px; padding: .3rem .5rem; font: inherit; font-size: .8rem; max-width: 220px; cursor: pointer; }
    .os__school option { color: #101828; }
    .os__sp { flex: 1; } .os__who { font-size: .85rem; opacity: .9; }
    .os__bell { position: relative; text-decoration: none; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.2); border-radius: 12px; padding: .3rem .6rem; }
    .os__bell i { position: absolute; top: -6px; right: -6px; background: #ef4444; color: #fff; font-style: normal; font-size: .62rem; font-weight: 800; min-width: 18px; height: 18px; border-radius: 999px; display: grid; place-items: center; padding: 0 4px; }
    .os__out { background: transparent; color: #fff; border: 1px solid rgba(255,255,255,.4); border-radius: 10px; padding: .35rem .8rem; font: inherit; font-size: .82rem; font-weight: 700; cursor: pointer; }
    .os__burger { display: none; background: none; border: none; color: #fff; font-size: 1.4rem; cursor: pointer; }
    .os__body { display: grid; grid-template-columns: 188px 1fr; }
    .os__nav { display: grid; gap: .25rem; align-content: start; padding: .7rem .5rem; background: #fff; border-right: 1px solid #e6e9ef; min-height: calc(100vh - 42px); position: sticky; top: 42px; height: calc(100vh - 42px); }
    .os__nav a { text-decoration: none; color: #344054; font-weight: 600; font-size: .82rem; padding: .45rem .65rem; border-radius: 9px; display: flex; align-items: center; gap: .4rem; }
    .os__nav a:hover { background: #f2f4f7; } .os__nav a.on { background: #ecfdf3; color: #14532d; }
    .os__n { margin-left: auto; background: #ef4444; color: #fff; font-style: normal; font-size: .68rem; border-radius: 999px; padding: 0 .45rem; }
    .os__main { padding: .9rem 1.1rem 2rem; min-width: 0; font-size: .85rem; }
    .os__main ::ng-deep h1 { font-size: 1.25rem; }
    .os__main ::ng-deep .fx-head { margin-bottom: .7rem; }
    .os__main ::ng-deep .fx-head p { font-size: .8rem; }
    .os__main ::ng-deep .card { padding: .8rem 1rem; border-radius: 14px; margin-bottom: .7rem; }
    .os__main ::ng-deep .card h3 { font-size: .9rem; margin-bottom: .5rem; }
    .os__main ::ng-deep .kpis { gap: .6rem; margin-bottom: .7rem; }
    .os__main ::ng-deep .kpi { padding: .6rem .8rem; }
    .os__main ::ng-deep .btn { padding: .4rem .8rem; font-size: .8rem; }
    .os__main ::ng-deep .btn--sm { padding: .25rem .6rem; font-size: .74rem; }
    .os__main ::ng-deep .tbl { font-size: .8rem; }
    .os__main ::ng-deep .tbl th { padding: .45rem .65rem; }
    .os__main ::ng-deep .tbl td { padding: .45rem .65rem; }
    .os__main ::ng-deep .rows li { padding: .45rem 0; }
    .os__main ::ng-deep .grid-2e { gap: .7rem; }
    @media (max-width: 900px) {
      .os__burger { display: block; } .os__who { display: none; }
      .os__body { grid-template-columns: 1fr; }
      .os__nav { position: fixed; left: 0; top: 42px; z-index: 40; width: 240px; transform: translateX(-100%); transition: transform .2s; box-shadow: 0 20px 40px rgba(0,0,0,.2); }
      .os__nav.open { transform: none; }
    }
  `
})
export class OwnerShellComponent {
  protected readonly store = inject(AuthStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly api = inject(OwnerService);
  protected readonly open = signal(false);
  protected readonly unread = signal(0);
  protected readonly schools = signal<SchoolRow[]>([]);
  protected readonly switching = signal(false);

  constructor() {
    this.api.schools({ pageSize: 500 }).subscribe({ next: (r) => this.schools.set(r?.items ?? []), error: () => undefined });
    this.poll();
    const t = setInterval(() => this.poll(), 45000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  private poll(): void {
    this.api.notifications({ unreadOnly: true, pageSize: 1 }).subscribe({ next: (n) => this.unread.set(n?.unread_count ?? 0), error: () => undefined });
  }

  /** Opens the chosen school's portal on this session (audited server-side), then goes to its dashboard. */
  protected openSchool(id: string): void {
    const tenantId = Number(id);
    if (!tenantId || this.switching()) return;
    this.switching.set(true);
    this.auth.switchSchool(tenantId).subscribe({
      next: () => { this.switching.set(false); void this.router.navigateByUrl('/dashboard'); },
      error: () => { this.switching.set(false); alert('Could not open this school. Please try again.'); }
    });
  }
  protected logout(): void {
    this.auth.logout();
    void this.router.navigate(['/owner/login']);
  }
}
