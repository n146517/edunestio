import { Component, inject, signal, effect, computed, HostListener } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfirmService, ConfirmField } from './confirm.service';

/** Renders the app-wide confirm / prompt / alert popup. Placed once in the root template. */
@Component({
  selector: 'app-confirm-host',
  imports: [FormsModule],
  template: `
    @if (svc.current(); as c) {
      <div class="cf-backdrop" role="presentation">
        <div class="cf" role="alertdialog" aria-modal="true" [attr.aria-label]="c.title" [class]="'cf cf--' + tone()">
          <div class="cf__icon" aria-hidden="true">
            @switch (tone()) {
              @case ('danger') { <svg viewBox="0 0 24 24"><path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg> }
              @case ('warning') { <svg viewBox="0 0 24 24"><path d="M12 8v5m0 3h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z"/></svg> }
              @case ('success') { <svg viewBox="0 0 24 24"><path d="m5 12 5 5L20 7"/></svg> }
              @case ('info') { <svg viewBox="0 0 24 24"><path d="M12 16v-5m0-3h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z"/></svg> }
              @default { <svg viewBox="0 0 24 24"><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3m.1 4h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z"/></svg> }
            }
          </div>
          <h2 class="cf__title">{{ c.title }}</h2>
          <p class="cf__msg">{{ c.message }}</p>

          @if (c.reasonLabel) {
            <label class="cf__field">
              <span>{{ c.reasonLabel }} @if (c.reasonRequired) { <b>*</b> }</span>
              <textarea rows="3" maxlength="300" [(ngModel)]="reason" placeholder="Type here"
                        [class.invalid]="touched() && c.reasonRequired && !reason().trim()"></textarea>
              @if (touched() && c.reasonRequired && !reason().trim()) { <small class="cf__err">This is required.</small> }
            </label>
          }

          @for (f of c.fields ?? []; track f.key) {
            <label class="cf__field">
              <span>{{ f.label }} @if (f.required) { <b>*</b> }</span>
              @if (f.type === 'textarea') {
                <textarea rows="3" [attr.maxlength]="f.maxLength ?? 500" [placeholder]="f.placeholder ?? ''"
                          [ngModel]="values()[f.key]" (ngModelChange)="set(f.key, $event)" [class.invalid]="!!errorOf(f)"></textarea>
              } @else {
                <input [type]="f.type === 'number' ? 'number' : 'text'" [attr.min]="f.min ?? null" [attr.max]="f.max ?? null"
                       [attr.maxlength]="f.maxLength ?? 200" [placeholder]="f.placeholder ?? ''"
                       [ngModel]="values()[f.key]" (ngModelChange)="set(f.key, $event)" [class.invalid]="!!errorOf(f)"
                       (keydown.enter)="confirm()" />
              }
              @if (errorOf(f); as e) { <small class="cf__err">{{ e }}</small> }
            </label>
          }

          <div class="cf__actions">
            @if (c.cancelText !== '') {
              <button type="button" class="cf__btn cf__btn--ghost" (click)="svc.answer(false)">{{ c.cancelText ?? 'Cancel' }}</button>
            }
            <button type="button" class="cf__btn" [class.cf__btn--danger]="tone() === 'danger'" (click)="confirm()">{{ c.confirmText ?? 'Confirm' }}</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .cf-backdrop { position: fixed; inset: 0; z-index: 3000; background: rgba(15, 23, 42, .5); backdrop-filter: blur(6px);
      display: flex; align-items: center; justify-content: center; padding: 1rem; animation: cf-fade .15s ease; }
    .cf { --tone: #4f46e5; --tone-soft: #eef2ff; width: 100%; max-width: 420px; background: #fff; border-radius: 22px; padding: 1.6rem 1.6rem 1.3rem;
      text-align: center; box-shadow: 0 40px 90px rgba(2, 6, 23, .35), 0 0 0 1px rgba(15, 23, 42, .04); animation: cf-pop .2s cubic-bezier(.2,.9,.3,1.2); }
    .cf--danger { --tone: #dc2626; --tone-soft: #fef2f2; }
    .cf--warning { --tone: #d97706; --tone-soft: #fffbeb; }
    .cf--success { --tone: #059669; --tone-soft: #ecfdf5; }
    .cf--info { --tone: #0284c7; --tone-soft: #f0f9ff; }
    .cf__icon { width: 58px; height: 58px; margin: 0 auto .9rem; border-radius: 50%; display: grid; place-items: center;
      background: var(--tone-soft); box-shadow: 0 0 0 8px color-mix(in srgb, var(--tone-soft) 55%, transparent); }
    .cf__icon svg { width: 28px; height: 28px; fill: none; stroke: var(--tone); stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .cf__title { margin: 0 0 .35rem; font-size: 1.15rem; font-weight: 750; color: #0f172a; letter-spacing: -.01em; }
    .cf__msg { margin: 0 0 1rem; color: #475569; line-height: 1.55; font-size: .92rem; white-space: pre-line; }
    .cf__field { display: flex; flex-direction: column; gap: .3rem; text-align: left; font-size: .8rem; font-weight: 650; color: #344054; margin-bottom: .75rem; }
    .cf__field b { color: #dc2626; }
    .cf__field input, .cf__field textarea { border: 1.5px solid #d0d5dd; border-radius: 12px; padding: .6rem .75rem; font: inherit; font-weight: 400;
      font-size: .92rem; color: #0f172a; resize: vertical; outline: none; transition: border-color .15s, box-shadow .15s; }
    .cf__field input:focus, .cf__field textarea:focus { border-color: var(--tone); box-shadow: 0 0 0 4px var(--tone-soft); }
    .cf__field .invalid { border-color: #dc2626; }
    .cf__err { color: #dc2626; font-weight: 500; font-size: .76rem; }
    .cf__actions { display: flex; gap: .6rem; justify-content: center; margin-top: .4rem; }
    .cf__btn { flex: 1; padding: .7rem 1rem; border-radius: 12px; border: none; font: inherit; font-weight: 700; font-size: .9rem; cursor: pointer;
      color: #fff; background: linear-gradient(135deg, var(--tone), color-mix(in srgb, var(--tone) 75%, #000)); box-shadow: 0 8px 20px -8px var(--tone);
      transition: transform .1s, filter .15s; }
    .cf__btn:hover { filter: brightness(1.07); } .cf__btn:active { transform: translateY(1px); }
    .cf__btn--danger { --tone: #dc2626; }
    .cf__btn--ghost { color: #344054; background: #fff; border: 1.5px solid #d0d5dd; box-shadow: none; }
    .cf__btn--ghost:hover { background: #f8fafc; filter: none; }
    @keyframes cf-fade { from { opacity: 0; } to { opacity: 1; } }
    @keyframes cf-pop { from { opacity: 0; transform: translateY(14px) scale(.96); } to { opacity: 1; transform: none; } }
  `
})
export class ConfirmHostComponent {
  protected readonly svc = inject(ConfirmService);
  protected readonly reason = signal('');
  protected readonly touched = signal(false);
  protected readonly values = signal<Record<string, string>>({});
  protected readonly tone = computed(() => {
    const c = this.svc.current();
    return c?.tone ?? (c?.danger ? 'danger' : 'question');
  });

  constructor() {
    // reset inputs whenever a new popup opens
    effect(() => {
      const c = this.svc.current();
      if (!c) return;
      this.reason.set('');
      this.touched.set(false);
      const v: Record<string, string> = {};
      for (const f of c.fields ?? []) v[f.key] = f.value === null || f.value === undefined ? '' : String(f.value);
      this.values.set(v);
    });
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void { if (this.svc.current()) this.svc.answer(false); }

  protected set(key: string, v: unknown): void {
    this.values.update((m) => ({ ...m, [key]: v === null || v === undefined ? '' : String(v) }));
  }

  protected errorOf(f: ConfirmField): string | null {
    if (!this.touched()) return null;
    const raw = (this.values()[f.key] ?? '').trim();
    if (!raw) return f.required ? 'This is required.' : null;
    if (f.type === 'number') {
      const n = Number(raw);
      if (isNaN(n)) return 'Enter a valid number.';
      if (f.min !== undefined && n < f.min) return `Must be at least ${f.min}.`;
      if (f.max !== undefined && n > f.max) return `Must be at most ${f.max}.`;
    }
    return null;
  }

  protected confirm(): void {
    const c = this.svc.current();
    if (!c) return;
    this.touched.set(true);
    if (c.reasonLabel && c.reasonRequired && !this.reason().trim()) return;
    if ((c.fields ?? []).some((f) => this.errorOf(f))) return;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.values())) out[k] = v.trim();
    this.svc.answer(true, this.reason(), out);
  }
}
