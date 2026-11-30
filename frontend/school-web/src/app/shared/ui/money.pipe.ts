import { Pipe, PipeTransform } from '@angular/core';

const cache = new Map<string, Intl.NumberFormat>();

/** Formats an amount in the school's currency, e.g. {{ 1200 | money:'INR' }} -> ₹1,200.00 */
export function formatMoney(value: number | null | undefined, currency?: string | null): string {
  const code = (currency || 'INR').toUpperCase();
  let f = cache.get(code);
  if (!f) {
    try {
      f = new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: code, minimumFractionDigits: 2 });
    } catch {
      f = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 });
    }
    cache.set(code, f);
  }
  return f.format(Number(value ?? 0));
}

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(value: number | null | undefined, currency?: string | null): string {
    return formatMoney(value, currency);
  }
}
