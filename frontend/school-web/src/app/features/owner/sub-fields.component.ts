import { Component, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BillingCycle, Plan, SubscriptionInput } from '../../core/models/billing.models';
import { MoneyPipe } from '../../shared/ui/money.pipe';

/** Editable subscription settings of one school. Prices start from the chosen plan and can be overridden per school. */
export interface SubForm {
  planId: number | null; cycle: BillingCycle; base: number; per: number; discount: number; grace: number;
  trial: number | null; autoRestrict: boolean; startDate: string;
  contactName: string; contactPhone: string; contactEmail: string; notes: string;
}

export function emptySubForm(): SubForm {
  return { planId: null, cycle: 'Monthly', base: 0, per: 0, discount: 0, grace: 7, trial: null, autoRestrict: true, startDate: '', contactName: '', contactPhone: '', contactEmail: '', notes: '' };
}

export function toSubscriptionInput(f: SubForm, opts: { isNew: boolean; canSetTrial: boolean }): SubscriptionInput {
  return {
    PlanId: f.planId, BillingCycle: f.cycle, BasePrice: Number(f.base) || 0, PerStudentPrice: Number(f.per) || 0, DiscountPercent: Number(f.discount) || 0,
    GraceDays: Number(f.grace) || 0, AutoRestrict: f.autoRestrict,
    TrialDays: opts.canSetTrial && f.trial !== null && `${f.trial}` !== '' ? Number(f.trial) : null,
    StartDate: opts.isNew && f.startDate ? f.startDate : null,
    ContactName: f.contactName.trim(), ContactPhone: f.contactPhone.trim(), ContactEmail: f.contactEmail.trim(), Notes: f.notes.trim()
  };
}

@Component({
  selector: 'app-sub-fields',
  imports: [FormsModule, MoneyPipe],
  template: `
    @let f = m();
    <div class="form">
      <p class="sect">Plan &amp; pricing</p>
      <label>Plan
        <select name="plan" [(ngModel)]="f.planId" (ngModelChange)="pick($event)">
          <option [ngValue]="null" disabled>Choose a plan…</option>
          @for (p of plans(); track p.plan_id) { <option [ngValue]="p.plan_id">{{ p.name }} ({{ p.billing_cycle }})</option> }
        </select></label>
      <div class="two">
        <label>Billing cycle<select name="cycle" [(ngModel)]="f.cycle"><option value="Monthly">Monthly</option><option value="Yearly">Yearly</option></select></label>
        <label>Discount (%)<input type="number" name="disc" [(ngModel)]="f.discount" min="0" max="100" step="0.01" /></label>
      </div>
      <div class="two">
        <label>Fixed price per cycle<input type="number" name="base" [(ngModel)]="f.base" min="0" step="0.01" /></label>
        <label>Price per student per cycle<input type="number" name="per" [(ngModel)]="f.per" min="0" step="0.01" /></label>
      </div>
      <p class="due-note">Estimated invoice for {{ students() }} active student(s): <b>{{ estimate() | money }}</b> per {{ f.cycle === 'Yearly' ? 'year' : 'month' }}.</p>
      <p class="sect">Free days &amp; restriction</p>
      <div class="two">
        @if (canTrial()) { <label>Free trial (days)<input type="number" name="trial" [(ngModel)]="f.trial" min="0" max="365" /></label> }
        <label>Grace / cooling period (days)<input type="number" name="grace" [(ngModel)]="f.grace" min="0" max="90" /></label>
      </div>
      @if (isNew()) { <label>Start date<input type="date" name="start" [(ngModel)]="f.startDate" /></label> }
      <label class="check"><input type="checkbox" name="restrict" [(ngModel)]="f.autoRestrict" /> Restrict the school to the Billing page when the grace period ends unpaid</label>
      <p class="sect">Billing contact (WhatsApp)</p>
      <div class="two">
        <label>Contact name<input type="text" name="cn" [(ngModel)]="f.contactName" maxlength="150" /></label>
        <label>WhatsApp number<input type="tel" name="cp" [(ngModel)]="f.contactPhone" maxlength="20" placeholder="e.g. 9876543210" /></label>
      </div>
      <label>Email<input type="email" name="ce" [(ngModel)]="f.contactEmail" maxlength="200" /></label>
      <label>Internal notes<input type="text" name="notes" [(ngModel)]="f.notes" maxlength="500" /></label>
    </div>
  `
})
export class SubFieldsComponent {
  readonly m = input.required<SubForm>();
  readonly plans = input.required<Plan[]>();
  readonly isNew = input(false);
  readonly canTrial = input(true);
  /** Used for the live price estimate. */
  readonly students = input(0);

  protected estimate(): number {
    const f = this.m();
    const gross = (Number(f.base) || 0) + (Number(f.per) || 0) * this.students();
    return gross - gross * ((Number(f.discount) || 0) / 100);
  }

  protected pick(id: number | null): void {
    const p = this.plans().find((x) => x.plan_id === id);
    if (!p) return;
    const f = this.m();
    f.cycle = p.billing_cycle; f.base = p.base_price; f.per = p.per_student_price; f.grace = p.grace_days;
    if (this.isNew() || this.canTrial()) f.trial = p.trial_days;
  }
}
