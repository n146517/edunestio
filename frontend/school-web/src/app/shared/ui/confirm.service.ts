import { Injectable, signal } from '@angular/core';

/** Extra input shown inside the popup (replaces window.prompt). */
export interface ConfirmField {
  key: string;
  label: string;
  type?: 'text' | 'textarea' | 'number';
  value?: string | number | null;
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  maxLength?: number;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  /** Red confirm button for destructive actions. */
  danger?: boolean;
  /** Icon/colour of the popup. Defaults to 'danger' when danger=true, else 'question'. */
  tone?: 'question' | 'danger' | 'warning' | 'info' | 'success';
  /** When set, the user must type a reason (shown as a textarea with this label). */
  reasonLabel?: string;
  reasonRequired?: boolean;
  /** Any number of extra inputs; values come back in ConfirmResult.values. */
  fields?: ConfirmField[];
}

export interface ConfirmResult { ok: boolean; reason: string; values: Record<string, string>; }

interface Pending extends ConfirmOptions { resolve: (r: ConfirmResult) => void; }

/**
 * Promise-based popup that replaces window.confirm / window.prompt / window.alert.
 * Rendered once by <app-confirm-host /> in the root template.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly current = signal<Pending | null>(null);

  ask(options: ConfirmOptions): Promise<ConfirmResult> {
    // if a popup is already open, cancel it first so its caller is not left hanging
    this.current()?.resolve({ ok: false, reason: '', values: {} });
    return new Promise((resolve) => this.current.set({ ...options, resolve }));
  }

  /** Simple yes/no. */
  async yes(title: string, message: string, opts: Partial<ConfirmOptions> = {}): Promise<boolean> {
    return (await this.ask({ title, message, ...opts })).ok;
  }

  /** Message-only popup with a single OK button (replaces window.alert). */
  async alert(title: string, message: string, tone: ConfirmOptions['tone'] = 'info'): Promise<void> {
    await this.ask({ title, message, tone, confirmText: 'OK', cancelText: '' });
  }

  answer(ok: boolean, reason = '', values: Record<string, string> = {}): void {
    const c = this.current();
    this.current.set(null);
    c?.resolve({ ok, reason: reason.trim(), values });
  }
}
