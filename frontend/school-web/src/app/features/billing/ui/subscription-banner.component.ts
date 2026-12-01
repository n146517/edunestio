import { Component, DestroyRef, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../../../core/auth/auth.store';
import { BillingService } from '../data/billing.service';
import { SchoolBillingSummary } from '../../../core/models/billing.models';

interface BannerMsg { level: 'info' | 'warn' | 'bad'; title: string; text: string; cta: string; }

/**
 * Strip shown at the top of every school page when the subscription needs attention: trial/plan ending within
 * 7 days, payment overdue (grace period) or expired. Only for users who can see billing. Refreshes every 5 minutes.
 */
@Component({
  selector: 'app-subscription-banner',
  imports: [RouterLink],
  template: `
    @if (msg(); as m) {
      <div class="sb" [class.sb--bad]="m.level === 'bad'" [class.sb--warn]="m.level === 'warn'" role="status">
        <span class="sb__ic" aria-hidden="true">{{ m.level === 'bad' ? '⛔' : m.level === 'warn' ? '⚠️' : '🔔' }}</span>
        <div class="sb__txt"><b>{{ m.title }}</b> {{ m.text }}</div>
        <a routerLink="/billing" class="sb__btn">{{ m.cta }}</a>
      </div>
    }
  `,
  styles: `
    .sb { display: flex; align-items: center; gap: .8rem; padding: .65rem 1rem; border-radius: 12px; margin-bottom: 1rem; background: #eff8ff; border: 1px solid #b2ddff; color: #175cd3; font-size: .88rem; }
    .sb--warn { background: #fffaeb; border-color: #fedf89; color: #b54708; }
    .sb--bad { background: #fef3f2; border-color: #fecdca; color: #b42318; }
    .sb__ic { font-size: 1.2rem; } .sb__txt { flex: 1; }
    .sb__btn { background: #16a34a; color: #fff; text-decoration: none; font-weight: 700; font-size: .8rem; padding: .4rem .9rem; border-radius: 999px; white-space: nowrap; }
    .sb--bad .sb__btn { background: #dc2626; }
  `
})
export class SubscriptionBannerComponent {
  private readonly api = inject(BillingService);
  private readonly auth = inject(AuthStore);
  private readonly sum = signal<SchoolBillingSummary | null>(null);
  private readonly datePipe = new DatePipe('en-US');

  protected readonly msg = signal<BannerMsg | null>(null);

  constructor() {
    if (!this.auth.hasPermission('billing.view') || !this.auth.tenantId() || this.auth.hasRole('SaaSSuperAdmin')) return;
    this.refresh();
    const t = setInterval(() => this.refresh(), 300000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  private refresh(): void {
    this.api.summary().subscribe({ next: (s) => { this.sum.set(s); this.msg.set(this.build(s)); }, error: () => this.msg.set(null) });
  }

  private d(v: string | undefined): string { return this.datePipe.transform(v, 'dd MMM yyyy') ?? ''; }

  private build(s: SchoolBillingSummary | null): BannerMsg | null {
    if (!s?.has_subscription || s.status === 'Cancelled') return null;
    if (s.status === 'Expired')
      return { level: 'bad', title: 'Subscription expired.', text: `Access is restricted until the pending invoice is paid.`, cta: 'Pay now' };
    if (s.status === 'Grace')
      return { level: 'warn', title: 'Payment overdue.', text: `Your plan expired on ${this.d(s.current_period_end)}. Grace period ends ${this.d(s.grace_end)}.`, cta: 'Pay now' };
    if ((s.days_left ?? 99) <= 7)
      return { level: (s.days_left ?? 0) <= 2 ? 'warn' : 'info', title: `${s.status === 'Trial' ? 'Trial' : 'Subscription'} ends in ${s.days_left} day(s).`,
        text: s.open_invoice ? 'Pay the invoice to continue without interruption.' : 'A renewal invoice will be sent to your WhatsApp.', cta: s.open_invoice ? 'Pay now' : 'View' };
    return null;
  }
}
