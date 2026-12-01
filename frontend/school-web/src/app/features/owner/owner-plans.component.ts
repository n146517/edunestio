import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { OwnerService } from './data/owner.service';
import { BillingCycle, Plan } from '../../core/models/billing.models';
import { ModalComponent } from '../../shared/ui/modal.component';
import { MoneyPipe, formatMoney } from '../../shared/ui/money.pipe';
import { NotificationService } from '../../core/services/notification.service';
import { pricingText } from '../billing/billing.util';

interface PlanForm {
  id: number | null; code: string; name: string; description: string; cycle: BillingCycle;
  model: 'Flat' | 'PerStudent' | 'Hybrid'; base: number; per: number; currency: string; trial: number; grace: number; active: boolean; sort: number;
}

/** Dynamic plans: flat, per-student or both, billed monthly or yearly, with trial and grace ("cooling") days. */
@Component({
  selector: 'app-owner-plans',
  imports: [FormsModule, ModalComponent, MoneyPipe],
  template: `
    <section class="ux">
      <div class="fx-head">
        <div><h1>Subscription plans</h1><p>Create any plan you need: a fixed price, a price per student, or both. Bill monthly or yearly.</p></div>
        <button type="button" class="btn btn--primary keep" (click)="openNew()">+ New plan</button>
      </div>
      <div class="card">
        <div class="tablewrap"><table class="tbl">
          <thead><tr><th>Plan</th><th>Pricing</th><th>Cycle</th><th>Trial</th><th>Grace</th><th>Schools</th><th>Status</th><th class="r"></th></tr></thead>
          <tbody>
            @for (p of plans(); track p.plan_id) {
              <tr>
                <td><b>{{ p.name }}</b><br /><small class="muted">{{ p.code }}{{ p.description ? ' · ' + p.description : '' }}</small></td>
                <td>{{ text(p) }}</td><td>{{ p.billing_cycle }}</td><td>{{ p.trial_days }} day(s)</td><td>{{ p.grace_days }} day(s)</td><td>{{ p.subscribers }}</td>
                <td><span class="chip" [class.chip--ok]="p.is_active">{{ p.is_active ? 'Active' : 'Hidden' }}</span></td>
                <td class="acts"><button type="button" class="btn btn--sm" (click)="edit(p)">Edit</button>
                  <button type="button" class="btn btn--sm" (click)="toggle(p)">{{ p.is_active ? 'Hide' : 'Show' }}</button></td>
              </tr>
            } @empty { <tr><td colspan="8" class="pad muted">No plans yet.</td></tr> }
          </tbody>
        </table></div>
        <p class="hint">Hidden plans cannot be chosen for new schools. Schools already on a plan keep their prices.</p>
      </div>

      @if (form(); as f) {
        <app-modal [title]="f.id ? 'Edit plan' : 'New plan'" size="lg" (closed)="form.set(null)">
          <form class="form" id="planform" (ngSubmit)="save()">
            <div class="two">
              <label>Plan name<input type="text" name="name" [(ngModel)]="f.name" required maxlength="120" /></label>
              <label>Code<input type="text" name="code" [(ngModel)]="f.code" required maxlength="40" placeholder="e.g. PREMIUM-Y" /></label>
            </div>
            <label>Description<input type="text" name="desc" [(ngModel)]="f.description" maxlength="500" /></label>
            <div class="two">
              <label>Billing cycle
                <select name="cycle" [(ngModel)]="f.cycle"><option value="Monthly">Monthly (month-wise)</option><option value="Yearly">Yearly (year-wise)</option></select></label>
              <label>Pricing type
                <select name="model" [(ngModel)]="f.model" (ngModelChange)="onModel($event)">
                  <option value="Flat">Fixed price for the school</option>
                  <option value="PerStudent">Per student</option>
                  <option value="Hybrid">Fixed price + per student</option>
                </select></label>
            </div>
            <div class="two">
              @if (f.model !== 'PerStudent') { <label>Fixed price per {{ f.cycle === 'Yearly' ? 'year' : 'month' }}<input type="number" name="base" [(ngModel)]="f.base" min="0" step="0.01" /></label> }
              @if (f.model !== 'Flat') { <label>Price per student per {{ f.cycle === 'Yearly' ? 'year' : 'month' }}<input type="number" name="per" [(ngModel)]="f.per" min="0" step="0.01" /></label> }
            </div>
            <div class="three">
              <label>Free trial (days)<input type="number" name="trial" [(ngModel)]="f.trial" min="0" max="365" /></label>
              <label>Grace / cooling period (days)<input type="number" name="grace" [(ngModel)]="f.grace" min="0" max="90" /></label>
              <label>Currency<input type="text" name="cur" [(ngModel)]="f.currency" maxlength="3" /></label>
            </div>
            <div class="two">
              <label>Sort order<input type="number" name="sort" [(ngModel)]="f.sort" /></label>
              <label class="check"><input type="checkbox" name="active" [(ngModel)]="f.active" /> Available for new schools</label>
            </div>
            <p class="due-note"><b>Example:</b> a school with 250 students pays <b>{{ example(f) | money: f.currency }}</b> per {{ f.cycle === 'Yearly' ? 'year' : 'month' }}.
              After the plan ends the school gets {{ f.grace }} free day(s) before access is restricted.</p>
          </form>
          <div footer>
            <button type="button" class="btn" (click)="form.set(null)">Cancel</button>
            <button type="submit" form="planform" class="btn btn--primary keep" [disabled]="busy() || !f.name.trim() || !f.code.trim()">Save plan</button>
          </div>
        </app-modal>
      }
    </section>
  `
})
export class OwnerPlansComponent {
  private readonly api = inject(OwnerService);
  private readonly toast = inject(NotificationService);
  protected readonly plans = signal<Plan[]>([]);
  protected readonly form = signal<PlanForm | null>(null);
  protected readonly busy = signal(false);

  constructor() { this.load(); }

  private load(): void { this.api.plans().subscribe((p) => this.plans.set(p)); }

  protected text(p: Plan): string { return pricingText(p.pricing_model, p.base_price, p.per_student_price, p.billing_cycle, (n) => formatMoney(n, p.currency_code)); }
  protected example(f: PlanForm): number { return (f.model === 'PerStudent' ? 0 : f.base || 0) + (f.model === 'Flat' ? 0 : (f.per || 0) * 250); }

  protected openNew(): void {
    this.form.set({ id: null, code: '', name: '', description: '', cycle: 'Monthly', model: 'PerStudent', base: 0, per: 0, currency: 'INR', trial: 14, grace: 7, active: true, sort: this.plans().length + 1 });
  }

  protected edit(p: Plan): void {
    this.form.set({ id: p.plan_id, code: p.code, name: p.name, description: p.description ?? '', cycle: p.billing_cycle, model: p.pricing_model,
      base: p.base_price, per: p.per_student_price, currency: p.currency_code, trial: p.trial_days, grace: p.grace_days, active: p.is_active, sort: p.sort_order });
  }

  protected onModel(m: string): void {
    const f = this.form();
    if (!f) return;
    if (m === 'Flat') f.per = 0;
    if (m === 'PerStudent') f.base = 0;
  }

  private body(f: PlanForm) {
    return {
      Code: f.code.trim(), Name: f.name.trim(), Description: f.description.trim() || null, BillingCycle: f.cycle,
      BasePrice: f.model === 'PerStudent' ? 0 : Number(f.base) || 0, PerStudentPrice: f.model === 'Flat' ? 0 : Number(f.per) || 0,
      CurrencyCode: f.currency.trim().toUpperCase() || 'INR', TrialDays: Number(f.trial) || 0, GraceDays: Number(f.grace) || 0, IsActive: f.active, SortOrder: Number(f.sort) || 0
    };
  }

  protected save(): void {
    const f = this.form();
    if (!f) return;
    this.busy.set(true);
    const req = f.id ? this.api.updatePlan(f.id, this.body(f)) : this.api.createPlan(this.body(f));
    req.subscribe({
      next: () => { this.busy.set(false); this.form.set(null); this.toast.success('Plan saved.'); this.load(); },
      error: () => this.busy.set(false)
    });
  }

  protected toggle(p: Plan): void {
    const f: PlanForm = { id: p.plan_id, code: p.code, name: p.name, description: p.description ?? '', cycle: p.billing_cycle, model: p.pricing_model,
      base: p.base_price, per: p.per_student_price, currency: p.currency_code, trial: p.trial_days, grace: p.grace_days, active: !p.is_active, sort: p.sort_order };
    this.api.updatePlan(p.plan_id, this.body(f)).subscribe(() => this.load());
  }
}
