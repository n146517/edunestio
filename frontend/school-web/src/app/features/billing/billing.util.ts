import { InvoiceStatus, PricingModel, SubStatus } from '../../core/models/billing.models';

/** CSS chip class for a subscription status. */
export function subChip(s: SubStatus | string | null | undefined): string {
  switch (s) {
    case 'Active': return 'chip chip--ok';
    case 'Trial': return 'chip chip--info';
    case 'Grace': return 'chip chip--warn';
    case 'Expired': return 'chip chip--due';
    default: return 'chip';
  }
}

/** Label and chip class for an invoice (an unpaid invoice past its due date shows as Overdue). */
export function invoiceState(i: { status: InvoiceStatus; is_overdue: boolean; days_overdue?: number }): { label: string; css: string } {
  const st: InvoiceStatus = i.status;
  if (st === 'Paid') return { label: 'Paid', css: 'chip chip--ok' };
  if (st === 'Cancelled') return { label: 'Cancelled', css: 'chip' };
  if (i.is_overdue) return { label: i.days_overdue ? `Overdue ${i.days_overdue}d` : 'Overdue', css: 'chip chip--due' };
  return { label: st === 'Partial' ? 'Part paid' : 'Pending', css: 'chip chip--warn' };
}

export function pricingText(model: PricingModel | string | undefined, base: number | null | undefined, per: number | null | undefined, cycle: string | null | undefined, fmt: (n: number) => string): string {
  const c = (cycle ?? '').toLowerCase() === 'yearly' ? 'year' : 'month';
  if (model === 'PerStudent') return `${fmt(per ?? 0)} per student / ${c}`;
  if (model === 'Hybrid') return `${fmt(base ?? 0)} + ${fmt(per ?? 0)} per student / ${c}`;
  return `${fmt(base ?? 0)} / ${c}`;
}

/** WhatsApp click-to-chat link. */
export function waLink(phone: string, body: string): string {
  return `https://wa.me/${encodeURIComponent(phone.replace(/\D/g, ''))}?text=${encodeURIComponent(body)}`;
}
