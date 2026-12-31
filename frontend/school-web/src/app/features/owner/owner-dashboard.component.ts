import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { OwnerService } from './data/owner.service';
import { OwnerDashboard } from '../../core/models/billing.models';
import { SendSummary } from '../../core/models/school.models';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { NotificationService } from '../../core/services/notification.service';
import { SendResultComponent } from '../communication/ui/send-result.component';
import { subChip } from '../billing/billing.util';

/** Owner dashboard: school counts by subscription state, revenue, overdue payments and what expires soon. */
@Component({
  selector: 'app-owner-dashboard',
  imports: [DatePipe, RouterLink, MoneyPipe, SendResultComponent],
  template: `
    <section class="ux">
      <div class="fx-head">
        <div><h1>Dashboard</h1><p>Subscriptions, payments and schools that need attention.</p></div>
        <button type="button" class="btn wr" [disabled]="busy()" (click)="runCheck()">🔄 Run billing check now</button>
      </div>
      @if (!d()) { <div class="skeleton">Loading…</div> }
      @else if (d(); as x) {
        @if (x.overdue_count > 0) {
          <div class="alert alert--warn" style="margin-bottom:1rem"><b>{{ x.overdue_count }} school(s) have overdue payments</b> (outstanding {{ x.outstanding | money }}). See the list below.</div>
        }
        <div class="kpis kpis--5 kpis--compact">
          <a class="kpi kpi--blue" routerLink="/owner/schools"><span class="kpi__ic">🏫</span><div><small>Schools</small><b>{{ x.schools_total }}</b><em>{{ x.schools_no_plan }} without a plan</em></div></a>
          <a class="kpi kpi--green" routerLink="/owner/schools" [queryParams]="{ status: 'Active' }"><span class="kpi__ic">✅</span><div><small>Active</small><b>{{ x.active }}</b><em>{{ x.trial }} on trial</em></div></a>
          <a class="kpi kpi--amber" routerLink="/owner/schools" [queryParams]="{ status: 'Grace' }"><span class="kpi__ic">⏳</span><div><small>In grace period</small><b>{{ x.grace }}</b><em>payment overdue</em></div></a>
          <a class="kpi kpi--red" routerLink="/owner/schools" [queryParams]="{ status: 'Expired' }"><span class="kpi__ic">⛔</span><div><small>Expired</small><b>{{ x.expired }}</b><em>access restricted</em></div></a>
          <a class="kpi kpi--slate" routerLink="/owner/schools" [queryParams]="{ status: 'Disabled' }"><span class="kpi__ic">🔒</span><div><small>Logins disabled</small><b>{{ x.schools_disabled }}</b><em>by you</em></div></a>
        </div>
        <div class="kpis kpis--sm kpis--compact">
          <div class="kpi kpi--teal"><span class="kpi__ic">💰</span><div><small>Collected this month</small><b>{{ x.collected_this_month | money }}</b><em>{{ x.collected_this_year | money }} this year</em></div></div>
          <div class="kpi kpi--red"><span class="kpi__ic">🧾</span><div><small>Outstanding</small><b>{{ x.outstanding | money }}</b><em>{{ x.overdue_count }} overdue invoice(s)</em></div></div>
          <div class="kpi kpi--violet"><span class="kpi__ic">📈</span><div><small>Monthly recurring (est.)</small><b>{{ x.monthly_recurring_estimate | money }}</b><em>yearly plans counted per month</em></div></div>
        </div>

        <div class="card">
          <div class="card__head"><h3>Overdue payments</h3><a routerLink="/owner/billing" [queryParams]="{ overdue: 1 }" class="btn btn--sm">All invoices</a></div>
          <div class="tablewrap"><table class="tbl">
            <thead><tr><th>School</th><th>Invoice</th><th>Due</th><th>Overdue</th><th>Status</th><th class="r">Balance</th><th class="r"></th></tr></thead>
            <tbody>
              @for (o of x.overdue; track o.invoice_id) {
                <tr>
                  <td><a [routerLink]="['/owner/schools', o.tenant_id]"><b>{{ o.school_name }}</b></a></td>
                  <td>{{ o.invoice_number }}</td><td>{{ o.due_date | date: 'dd MMM yyyy' }}</td>
                  <td><span class="chip chip--due">{{ o.days_overdue }} day(s)</span></td>
                  <td><span [class]="chip(o.subscription_status)">{{ o.subscription_status }}</span></td>
                  <td class="r">{{ o.balance | money: o.currency_code }}</td>
                  <td class="acts">
                    <button type="button" class="btn btn--sm btn--wa" (click)="remind(o.invoice_id)">💬 Remind</button>
                    <a class="btn btn--sm" [routerLink]="['/owner/schools', o.tenant_id]">Open</a>
                  </td>
                </tr>
              } @empty { <tr><td colspan="7" class="pad muted">No overdue payments. 🎉</td></tr> }
            </tbody>
          </table></div>
        </div>

        <div class="grid-2e">
          <div class="card">
            <h3>Expiring in the next 7 days</h3>
            <ul class="rows">
              @for (e of x.expiring_soon; track e.tenant_id) {
                <li><div><a [routerLink]="['/owner/schools', e.tenant_id]"><b>{{ e.school_name }}</b></a><small>{{ e.plan_name }} · {{ e.current_period_end | date: 'dd MMM yyyy' }}</small></div>
                  <span class="chip chip--warn">{{ e.days_left }} day(s)</span></li>
              } @empty { <li class="muted pad">Nothing expiring soon.</li> }
            </ul>
          </div>
          <div class="card">
            <h3>Recent payments</h3>
            <ul class="rows">
              @for (p of x.recent_payments; track p.payment_id) {
                <li><div><b>{{ p.school_name }}</b><small>{{ p.receipt_number }} · {{ p.method }} · {{ p.paid_on | date: 'dd MMM, hh:mm a' }}</small></div>
                  <b>{{ p.amount | money: p.currency_code }}</b></li>
              } @empty { <li class="muted pad">No payments yet.</li> }
            </ul>
          </div>
        </div>
      }
      @if (sent(); as m) { <app-send-result title="WhatsApp reminder" [summary]="m" [markSent]="mark" (closed)="sent.set(null)" /> }
    </section>
  `
})
export class OwnerDashboardComponent {
  private readonly api = inject(OwnerService);
  private readonly toast = inject(NotificationService);
  protected readonly d = signal<OwnerDashboard | null>(null);
  protected readonly busy = signal(false);
  protected readonly sent = signal<SendSummary | null>(null);
  protected readonly chip = subChip;
  protected readonly mark = (id: number): void => { this.api.markMessage(id, 'Sent').subscribe(); };

  constructor() { this.load(); }

  private load(): void { this.api.dashboard().subscribe((x) => this.d.set(x)); }

  protected runCheck(): void {
    this.busy.set(true);
    this.api.refresh().subscribe({
      next: () => { this.busy.set(false); this.toast.success('Billing check finished.'); this.load(); },
      error: () => this.busy.set(false)
    });
  }

  protected remind(invoiceId: number): void {
    this.api.remind(invoiceId).subscribe((m) => {
      if (!m) return;
      if (m.skipped > 0 && !m.queued && !m.sent) this.toast.error('This school has no WhatsApp number. Add one on the school page.');
      else if (m.sent > 0 && !m.queued) this.toast.success('Reminder sent on WhatsApp.');
      else this.sent.set(m);
    });
  }
}
