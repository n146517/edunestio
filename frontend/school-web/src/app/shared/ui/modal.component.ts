import { Component, HostListener, input, output } from '@angular/core';

/**
 * Reusable dialog. Usage:
 *   @if (open()) { <app-modal title="Add fee head" (closed)="open.set(false)"> ...body... <div footer>buttons</div> </app-modal> }
 * Closes on Escape, the X button and (optionally) a backdrop click.
 */
@Component({
  selector: 'app-modal',
  template: `
    <div class="backdrop" (mousedown)="onBackdrop($event)" role="presentation">
      <div class="dialog" [class.dialog--sm]="size() === 'sm'" [class.dialog--lg]="size() === 'lg'" [class.dialog--xl]="size() === 'xl'"
           role="dialog" aria-modal="true" [attr.aria-label]="title()">
        <header class="dialog__head">
          <div>
            <h2>{{ title() }}</h2>
            @if (subtitle()) { <p>{{ subtitle() }}</p> }
          </div>
          <button type="button" class="dialog__x" aria-label="Close" (click)="closed.emit()">&times;</button>
        </header>
        <div class="dialog__body"><ng-content /></div>
        <footer class="dialog__foot"><ng-content select="[footer]" /></footer>
      </div>
    </div>
  `,
  styles: `
    .backdrop { position: fixed; inset: 0; z-index: 2000; background: rgba(15, 23, 42, 0.55); backdrop-filter: blur(3px);
      display: flex; align-items: center; justify-content: center; padding: 1rem; animation: fade 0.15s ease; }
    .dialog { background: #fff; border-radius: 18px; width: 100%; max-width: 520px; max-height: 92vh; display: flex; flex-direction: column;
      box-shadow: 0 30px 80px rgba(2, 6, 23, 0.35); animation: pop 0.18s ease; overflow: hidden; }
    .dialog--sm { max-width: 400px; } .dialog--lg { max-width: 760px; } .dialog--xl { max-width: 1000px; }
    .dialog__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; padding: 1.1rem 1.4rem 0.8rem;
      border-bottom: 1px solid #eef1f5; }
    .dialog__head h2 { margin: 0; font-size: 1.1rem; color: #0f172a; }
    .dialog__head p { margin: 0.2rem 0 0; font-size: 0.82rem; color: #64748b; }
    .dialog__x { appearance: none; border: none; background: #f1f5f9; color: #475569; width: 32px; height: 32px; border-radius: 10px;
      font-size: 1.25rem; line-height: 1; cursor: pointer; flex: none; }
    .dialog__x:hover { background: #e2e8f0; }
    .dialog__body { padding: 1.1rem 1.4rem; overflow-y: auto; }
    .dialog__foot { display: flex; justify-content: flex-end; gap: 0.6rem; padding: 0.8rem 1.4rem 1.1rem; flex-wrap: wrap; }
    .dialog__foot:empty { display: none; }
    @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
    @keyframes pop { from { opacity: 0; transform: translateY(10px) scale(0.98); } to { opacity: 1; transform: none; } }
    @media print { .backdrop { position: static; background: none; padding: 0; backdrop-filter: none; display: block; }
      .dialog { box-shadow: none; max-height: none; max-width: none; } .dialog__head, .dialog__foot { display: none; } }
  `
})
export class ModalComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string>('');
  readonly size = input<'sm' | 'md' | 'lg' | 'xl'>('md');
  /** When false, clicking outside the dialog does not close it (use for forms with unsaved input). */
  readonly closeOnBackdrop = input<boolean>(false);
  readonly closed = output<void>();

  @HostListener('document:keydown.escape')
  protected onEscape(): void { this.closed.emit(); }

  protected onBackdrop(e: MouseEvent): void {
    if (this.closeOnBackdrop() && e.target === e.currentTarget) this.closed.emit();
  }
}
