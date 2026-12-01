import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { OwnerService } from './data/owner.service';
import { Plan, SchoolRow } from '../../core/models/billing.models';
import { ModalComponent } from '../../shared/ui/modal.component';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { ConfirmService } from '../../shared/ui/confirm.service';
import { NotificationService } from '../../core/services/notification.service';
import { SubFieldsComponent, SubForm, emptySubForm, toSubscriptionInput } from './sub-fields.component';
import { subChip } from '../billing/billing.util';

interface NewSchool {
  name: string; code: string; phone: string; email: string; address: string;
  adminUsername: string; adminName: string; adminEmail: string; adminPassword: string; sub: SubForm;
}

/** Schools on the platform: subscription state, enable/disable logins, onboarding a new school. */
@Component({
  selector: 'app-owner-schools',
  imports: [DatePipe, FormsModule, RouterLink, ModalComponent, MoneyPipe, SubFieldsComponent],
  template: `
    <section class="ux">
      <div class="fx-head">
        <div><h1>Schools</h1><p>Every school, its plan, expiry and login status.</p></div>
        <button type="button" class="btn btn--primary" (click)="openNew()">+ Onboard school</button>
      </div>
      <div class="filters">
        <label>Search<input type="search" [(ngModel)]="search" (keyup.enter)="reload()" placeholder="School name or code" /></label>
        <label>Status
          <select [(ngModel)]="status" (ngModelChange)="reload()">
            <option value="">All</option><option value="Trial">Trial</option><option value="Active">Active</option><option value="Grace">Grace period</option>
            <option value="Expired">Expired</option><option value="Overdue">Overdue payment</option><option value="Cancelled">Cancelled</option>
            <option value="None">No plan</option><option value="Disabled">Logins disabled</option>
          </select></label>
        <div class="filters__btns"><button type="button" class="btn" (click)="reload()">Search</button></div>
      </div>
      <div class="card">
        <div class="tablewrap"><table class="tbl">
          <thead><tr><th>School</th><th>Plan</th><th>Status</th><th>Valid until</th><th class="r">Students</th><th class="r">Outstanding</th><th>Logins</th><th class="r"></th></tr></thead>
          <tbody>
            @for (s of rows(); track s.tenant_id) {
              <tr>
                <td><a [routerLink]="['/owner/schools', s.tenant_id]"><b>{{ s.name }}</b></a><br /><small class="muted">{{ s.code }}</small></td>
                <td>@if (s.plan_name) { {{ s.plan_name }}<br /><small class="muted">{{ s.billing_cycle }}</small> } @else { <span class="muted">No plan</span> }</td>
                <td>@if (s.sub_status) { <span [class]="chip(s.sub_status)">{{ s.sub_status }}</span> } @if (s.is_overdue) { <span class="chip chip--due">Overdue</span> }</td>
                <td>{{ s.current_period_end ? (s.current_period_end | date: 'dd MMM yyyy') : '-' }}</td>
                <td class="r">{{ s.student_count }}</td>
                <td class="r">{{ s.outstanding | money: s.currency_code }}</td>
                <td><span class="chip" [class.chip--ok]="s.tenant_status !== 'Suspended'" [class.chip--due]="s.tenant_status === 'Suspended'">{{ s.tenant_status === 'Suspended' ? 'Disabled' : 'Enabled' }}</span></td>
                <td class="acts">
                  <a class="btn btn--sm" [routerLink]="['/owner/schools', s.tenant_id]">Manage</a>
                  <button type="button" class="btn btn--sm wr" [class.btn--danger-ghost]="s.tenant_status !== 'Suspended'" (click)="toggleAccess(s)">{{ s.tenant_status === 'Suspended' ? 'Enable' : 'Disable' }}</button>
                </td>
              </tr>
            } @empty { <tr><td colspan="8" class="pad muted">{{ loading() ? 'Loading…' : 'No schools found.' }}</td></tr> }
          </tbody>
        </table></div>
        <div class="pager"><span>{{ total() }} school(s)</span>
          <span><button type="button" class="btn btn--sm" [disabled]="page() <= 1" (click)="go(page() - 1)">Prev</button><span class="pg">Page {{ page() }}</span>
          <button type="button" class="btn btn--sm" [disabled]="page() * 20 >= total()" (click)="go(page() + 1)">Next</button></span></div>
      </div>

      @if (form(); as f) {
        <app-modal title="Onboard a new school" subtitle="Creates the school, its first admin login and the subscription." size="lg" (closed)="form.set(null)">
          <form class="form" id="newschool" (ngSubmit)="create()">
            <p class="sect">School</p>
            <div class="two">
              <label>School name<input type="text" name="name" [(ngModel)]="f.name" required maxlength="200" /></label>
              <label>School code<input type="text" name="code" [(ngModel)]="f.code" required maxlength="30" placeholder="e.g. greenfield" /></label>
            </div>
            <div class="two">
              <label>School phone<input type="tel" name="phone" [(ngModel)]="f.phone" maxlength="40" /></label>
              <label>School email<input type="email" name="email" [(ngModel)]="f.email" maxlength="200" /></label>
            </div>
            <label>Address<input type="text" name="addr" [(ngModel)]="f.address" maxlength="300" /></label>
            <p class="sect">School admin login</p>
            <div class="two">
              <label>Username<input type="text" name="au" [(ngModel)]="f.adminUsername" required maxlength="60" autocomplete="off" /></label>
              <label>Full name<input type="text" name="an" [(ngModel)]="f.adminName" maxlength="200" /></label>
            </div>
            <div class="two">
              <label>Email<input type="email" name="ae" [(ngModel)]="f.adminEmail" maxlength="200" /></label>
              <label>Password (min 8 characters)<input type="password" name="ap" [(ngModel)]="f.adminPassword" required minlength="8" autocomplete="new-password" /></label>
            </div>
            <app-sub-fields [m]="f.sub" [plans]="activePlans()" [isNew]="true" [canTrial]="true" />
          </form>
          <div footer>
            <button type="button" class="btn" (click)="form.set(null)">Cancel</button>
            <button type="submit" form="newschool" class="btn btn--primary" [disabled]="busy() || !valid(f)">Create school</button>
          </div>
        </app-modal>
      }
    </section>
  `
})
export class OwnerSchoolsComponent {
  private readonly api = inject(OwnerService);
  private readonly toast = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  private readonly router = inject(Router);

  protected readonly rows = signal<SchoolRow[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly plans = signal<Plan[]>([]);
  protected readonly form = signal<NewSchool | null>(null);
  protected search = '';
  protected status = inject(ActivatedRoute).snapshot.queryParamMap.get('status') ?? '';
  protected readonly chip = subChip;

  constructor() {
    this.api.plans().subscribe((p) => this.plans.set(p));
    this.reload();
  }

  protected activePlans(): Plan[] { return this.plans().filter((p) => p.is_active); }

  protected reload(): void { this.page.set(1); this.load(); }
  protected go(p: number): void { this.page.set(p); this.load(); }

  private load(): void {
    this.loading.set(true);
    this.api.schools({ search: this.search.trim(), status: this.status, page: this.page(), pageSize: 20 }).subscribe({
      next: (r) => { this.rows.set(r?.items ?? []); this.total.set(r?.total_count ?? 0); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  protected openNew(): void {
    this.form.set({ name: '', code: '', phone: '', email: '', address: '', adminUsername: '', adminName: '', adminEmail: '', adminPassword: '', sub: emptySubForm() });
  }

  protected valid(f: NewSchool): boolean {
    return !!f.name.trim() && !!f.code.trim() && !!f.adminUsername.trim() && f.adminPassword.length >= 8 && !!f.sub.planId;
  }

  protected create(): void {
    const f = this.form();
    if (!f || !this.valid(f)) return;
    this.busy.set(true);
    const sub = toSubscriptionInput(f.sub, { isNew: true, canSetTrial: true });
    this.api.createSchool({
      ...sub, Name: f.name.trim(), Code: f.code.trim().toLowerCase(), SchoolPhone: f.phone.trim() || null, SchoolEmail: f.email.trim() || null, SchoolAddress: f.address.trim() || null,
      AdminUsername: f.adminUsername.trim(), AdminFullName: f.adminName.trim() || null, AdminEmail: f.adminEmail.trim() || null, AdminPassword: f.adminPassword,
      ContactName: sub.ContactName || f.adminName.trim() || null, ContactPhone: sub.ContactPhone || f.phone.trim() || null, ContactEmail: sub.ContactEmail || f.adminEmail.trim() || null
    }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.form.set(null);
        this.toast.success('School created.');
        if (r.data?.tenant_id) void this.router.navigate(['/owner/schools', r.data.tenant_id]); else this.load();
      },
      error: () => this.busy.set(false)
    });
  }

  protected async toggleAccess(s: SchoolRow): Promise<void> {
    const enable = s.tenant_status === 'Suspended';
    const res = await this.confirm.ask({
      title: enable ? `Enable ${s.name}?` : `Disable ${s.name}?`,
      message: enable ? 'All logins of this school will work again.' : 'Nobody from this school can sign in, and open sessions end immediately. Their data is kept.',
      confirmText: enable ? 'Enable logins' : 'Disable logins', danger: !enable, tone: enable ? 'question' : 'danger',
      ...(enable ? {} : { reasonLabel: 'Reason (shown to the school)', reasonRequired: false })
    });
    if (!res.ok) return;
    this.api.setAccess(s.tenant_id, enable, res.reason).subscribe(() => { this.toast.success(enable ? 'Logins enabled.' : 'Logins disabled.'); this.load(); });
  }
}
