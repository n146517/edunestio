import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FeeService } from '../data/fee.service';
import { PublicPayService } from '../data/public-pay.service';
import { NotificationService } from '../../../core/services/notification.service';
import { CheckoutComponent } from './checkout.component';
import { MoneyPipe } from '../../../shared/ui/money.pipe';
import { OnlineInfo, OnlineOrder, OnlineResult, OnlineVerifyRequest } from '../../../core/models/school.models';

/**
 * "Pay now" card shared by the student portal and the public WhatsApp pay page.
 * Full or part payment, validated against the outstanding balance, then gateway checkout
 * and server-side verification. When `token` is set it uses the public pay-link API.
 */
@Component({
  selector: 'app-pay-now',
  imports: [FormsModule, CheckoutComponent, MoneyPipe],
  template: `
    <section class="pn">
      <div class="pn__head">
        <div>
          <h3>Pay online</h3>
          <p>Secure payment by UPI, card or net banking.</p>
        </div>
        <div class="pn__due"><span>Amount due</span><b>{{ balance() | money: currency() }}</b></div>
      </div>

      @if (!online().available) {
        <p class="pn__off">{{ online().message || 'Online payment is not available right now.' }}</p>
      } @else if (balance() <= 0) {
        <p class="pn__ok">🎉 All fees are paid. Nothing is due.</p>
      } @else {
        <div class="pn__choice" role="radiogroup" aria-label="Payment amount">
          <button type="button" role="radio" [attr.aria-checked]="!part()" [class.on]="!part()" (click)="setPart(false)">
            <b>Pay full</b><span>{{ balance() | money: currency() }}</span>
          </button>
          <button type="button" role="radio" [attr.aria-checked]="part()" [class.on]="part()" (click)="setPart(true)">
            <b>Pay part</b><span>Choose an amount</span>
          </button>
        </div>
        @if (part()) {
          <label class="pn__amt">
            <span>Amount to pay</span>
            <input type="number" inputmode="decimal" min="1" [max]="balance()" step="0.01" [ngModel]="amount()" (ngModelChange)="amount.set($event)"
                   [class.bad]="!!amountError()" placeholder="e.g. 500" />
          </label>
          @if (amountError(); as e) { <p class="pn__err">{{ e }}</p> }
        }
        <button type="button" class="pn__go" [disabled]="busy() || !!amountError()" (click)="start()">
          {{ busy() ? 'Please wait…' : 'Pay ' + (payable() | money: currency()) + ' securely' }}
        </button>
        @if (online().test_mode) { <p class="pn__test">Test mode: payments are simulated and no money is charged.</p> }
      }
    </section>

    @if (order(); as o) {
      <app-checkout [order]="o" (paid)="verify($event)" (cancelled)="order.set(null)" />
    }
  `,
  styles: `
    .pn { background: linear-gradient(135deg, #052e16, #14532d 55%, #166534); color: #fff; border-radius: 18px; padding: 1.2rem 1.3rem; box-shadow: 0 10px 30px rgba(20, 83, 45, .25); }
    .pn__head { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; align-items: flex-start; }
    .pn h3 { margin: 0; font-size: 1.1rem; } .pn p { margin: .2rem 0 0; color: #bbf7d0; font-size: .85rem; }
    .pn__due { text-align: right; } .pn__due span { display: block; font-size: .7rem; text-transform: uppercase; letter-spacing: .08em; color: #86efac; }
    .pn__due b { font-size: 1.7rem; letter-spacing: -.02em; }
    .pn__choice { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; margin: 1rem 0 .6rem; }
    .pn__choice button { background: rgba(255,255,255,.08); border: 1.5px solid rgba(255,255,255,.2); color: #fff; border-radius: 12px; padding: .65rem .8rem; text-align: left; cursor: pointer; font: inherit; display: flex; flex-direction: column; gap: .1rem; }
    .pn__choice button span { font-size: .78rem; color: #bbf7d0; }
    .pn__choice button.on { background: #fff; color: #14532d; border-color: #fff; } .pn__choice button.on span { color: #166534; }
    .pn__amt { display: flex; flex-direction: column; gap: .3rem; font-size: .78rem; font-weight: 700; color: #bbf7d0; margin-bottom: .5rem; }
    .pn__amt input { padding: .65rem .8rem; border-radius: 10px; border: 1.5px solid transparent; font: inherit; font-size: 1.05rem; font-weight: 700; }
    .pn__amt input.bad { border-color: #f87171; }
    .pn__err { color: #fecaca !important; }
    .pn__go { width: 100%; margin-top: .4rem; padding: .85rem; border-radius: 12px; border: none; background: #fbbf24; color: #422006; font: inherit; font-weight: 800; font-size: 1rem; cursor: pointer; }
    .pn__go:hover:not(:disabled) { background: #f59e0b; } .pn__go:disabled { opacity: .55; cursor: default; }
    .pn__test, .pn__off, .pn__ok { margin-top: .8rem !important; }
  `
})
export class PayNowComponent {
  private readonly fees = inject(FeeService);
  private readonly pub = inject(PublicPayService);
  private readonly notify = inject(NotificationService);

  readonly balance = input.required<number>();
  readonly currency = input<string>('INR');
  readonly online = input.required<OnlineInfo>();
  /** Set on the public WhatsApp pay page. */
  readonly token = input<string | null>(null);
  readonly paid = output<OnlineResult>();

  protected readonly part = signal(false);
  protected readonly amount = signal<number | null>(null);
  protected readonly busy = signal(false);
  protected readonly order = signal<OnlineOrder | null>(null);

  protected readonly payable = computed(() => (this.part() ? Number(this.amount() ?? 0) : this.balance()));
  protected readonly amountError = computed(() => {
    if (!this.part()) return null;
    const a = this.amount();
    if (a === null || a === undefined || (a as unknown) === '') return 'Enter the amount you want to pay.';
    const n = Number(a);
    if (!Number.isFinite(n) || n < 1) return 'Minimum payment is 1.00.';
    if (!/^\d+(\.\d{1,2})?$/.test(String(n))) return 'Use at most 2 decimal places.';
    if (n > this.balance()) return `Amount cannot be more than the due amount (${this.balance()}).`;
    return null;
  });

  protected setPart(v: boolean): void { this.part.set(v); if (!v) this.amount.set(null); }

  protected start(): void {
    if (this.amountError() || this.busy()) return;
    this.busy.set(true);
    const amt = this.part() ? Number(this.amount()) : null;
    const t = this.token();
    const call = t ? this.pub.order(t, amt) : this.fees.onlineOrder(amt);
    call.subscribe({
      next: (o) => { this.busy.set(false); this.order.set(o); },
      error: () => this.busy.set(false)
    });
  }

  protected verify(v: OnlineVerifyRequest): void {
    const t = this.token();
    this.busy.set(true);
    const call = t ? this.pub.verify(t, v) : this.fees.onlineVerify(v);
    call.subscribe({
      next: (r) => {
        this.busy.set(false);
        this.order.set(null);
        if (r) { this.notify.success(`Payment successful. Receipt ${r.receipt_number}`); this.paid.emit(r); }
      },
      error: () => { this.busy.set(false); this.order.set(null); }
    });
  }
}
