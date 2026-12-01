import { Component, OnInit, input, output, signal } from '@angular/core';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { MoneyPipe } from '../../../shared/ui/money.pipe';
import { OnlineOrder, OnlineVerifyRequest } from '../../../core/models/school.models';

declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open(): void; on(ev: string, cb: (r: unknown) => void): void }; }
}

type Method = 'upi' | 'card' | 'netbanking';

/**
 * Payment gateway window.
 *  - Razorpay: opens the real Razorpay checkout (UPI, cards, net banking, wallets).
 *  - Mock: a clearly-labelled sandbox for development. No money moves and no card data is collected.
 * It only reports back the gateway's payment id (and signature); the server verifies it.
 */
@Component({
  selector: 'app-checkout',
  imports: [ModalComponent, MoneyPipe],
  template: `
    @if (order().provider === 'Mock') {
      <app-modal title="Secure checkout" size="sm" (closed)="cancelled.emit()">
        <div class="gw">
          <div class="gw__test">TEST MODE · no real money is charged</div>
          <div class="gw__amt">
            <span>{{ order().school_name }}</span>
            <b>{{ order().amount | money: order().currency }}</b>
            <small>{{ order().student_name }}</small>
          </div>
          <div class="gw__methods" role="radiogroup" aria-label="Payment method">
            @for (m of methods; track m.id) {
              <button type="button" class="gw__m" role="radio" [attr.aria-checked]="method() === m.id" [class.on]="method() === m.id" (click)="method.set(m.id)">
                <span class="gw__ic">{{ m.icon }}</span><span>{{ m.label }}<small>{{ m.hint }}</small></span>
              </button>
            }
          </div>
        </div>
        <div footer>
          <button type="button" class="b b--ghost" (click)="cancelled.emit()">Cancel</button>
          <button type="button" class="b" [disabled]="busy()" (click)="mockPay()">Pay {{ order().amount | money: order().currency }}</button>
        </div>
      </app-modal>
    } @else {
      <app-modal title="Opening secure checkout…" size="sm" (closed)="cancelled.emit()">
        <p class="wait">{{ error() ?? 'Please complete the payment in the Razorpay window. Do not close this page.' }}</p>
        <div footer><button type="button" class="b b--ghost" (click)="cancelled.emit()">Cancel</button></div>
      </app-modal>
    }
  `,
  styles: `
    .gw__test { background: #fef3c7; color: #92400e; font-size: .72rem; font-weight: 800; letter-spacing: .06em; text-align: center; border-radius: 8px; padding: .3rem; }
    .gw__amt { text-align: center; padding: 1rem 0 .6rem; display: flex; flex-direction: column; gap: .15rem; }
    .gw__amt span { font-size: .8rem; color: #64748b; font-weight: 600; }
    .gw__amt b { font-size: 2rem; color: #0f172a; letter-spacing: -.02em; }
    .gw__amt small { color: #64748b; }
    .gw__methods { display: grid; gap: .5rem; }
    .gw__m { display: flex; gap: .8rem; align-items: center; text-align: left; padding: .7rem .9rem; border: 1.5px solid #e2e8f0; border-radius: 12px; background: #fff; cursor: pointer; font: inherit; font-weight: 700; color: #0f172a; }
    .gw__m small { display: block; font-weight: 500; color: #64748b; font-size: .74rem; }
    .gw__m.on { border-color: #16a34a; background: #f0fdf4; box-shadow: 0 0 0 3px rgba(22,163,74,.12); }
    .gw__ic { font-size: 1.4rem; }
    .wait { color: #475467; margin: 0; }
    .b { padding: .55rem 1.1rem; border-radius: 10px; border: 1px solid #15803d; background: #16a34a; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
    .b:disabled { opacity: .6; cursor: default; }
    .b--ghost { background: #fff; color: #475467; border-color: #d0d5dd; }
  `
})
export class CheckoutComponent implements OnInit {
  readonly order = input.required<OnlineOrder>();
  readonly paid = output<OnlineVerifyRequest>();
  readonly cancelled = output<void>();

  protected readonly method = signal<Method>('upi');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly methods: { id: Method; icon: string; label: string; hint: string }[] = [
    { id: 'upi', icon: '📱', label: 'UPI', hint: 'Google Pay, PhonePe, Paytm' },
    { id: 'card', icon: '💳', label: 'Debit / Credit card', hint: 'Visa, Mastercard, RuPay' },
    { id: 'netbanking', icon: '🏦', label: 'Net banking', hint: 'All major banks' }
  ];

  ngOnInit(): void {
    if (this.order().provider === 'Razorpay') void this.openRazorpay();
  }

  protected mockPay(): void {
    this.busy.set(true);
    const o = this.order();
    setTimeout(() => {
      this.paid.emit({ OrderId: o.order_id, ProviderOrderId: o.provider_order_id, ProviderPaymentId: `mock_pay_${crypto.randomUUID().replace(/-/g, '')}`, Signature: 'mock' });
    }, 700);
  }

  private async openRazorpay(): Promise<void> {
    const o = this.order();
    try {
      await this.loadScript('https://checkout.razorpay.com/v1/checkout.js');
      if (!window.Razorpay) throw new Error('Checkout failed to load');
      const rzp = new window.Razorpay({
        key: o.key_id,
        order_id: o.provider_order_id,
        amount: Math.round(o.amount * 100),
        currency: o.currency,
        name: o.school_name,
        description: o.description ?? `Fees: ${o.student_name}`,
        theme: { color: '#16a34a' },
        handler: (r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) =>
          this.paid.emit({ OrderId: o.order_id, ProviderOrderId: r.razorpay_order_id, ProviderPaymentId: r.razorpay_payment_id, Signature: r.razorpay_signature }),
        modal: { ondismiss: () => this.cancelled.emit() }
      });
      rzp.open();
    } catch {
      this.error.set('Could not load the payment window. Check your internet connection and try again.');
    }
  }

  private loadScript(src: string): Promise<void> {
    if (document.querySelector(`script[src="${src}"]`) && window.Razorpay) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('script'));
      document.head.appendChild(s);
    });
  }
}
