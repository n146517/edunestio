import { Component, inject, input, output, signal } from '@angular/core';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { CommunicationService } from '../data/communication.service';
import { QueuedMessage, SendSummary } from '../../../core/models/school.models';

/** Builds the click-to-chat link for a message (works with WhatsApp app and WhatsApp Web). */
export function waLink(phone: string, body: string): string {
  return `https://wa.me/${encodeURIComponent(phone.replace(/\D/g, ''))}?text=${encodeURIComponent(body)}`;
}

/**
 * Result popup after sending guardian messages. When the school has no automatic WhatsApp
 * provider the messages are queued; this popup lets staff open each one in WhatsApp with a tap.
 */
@Component({
  selector: 'app-send-result',
  imports: [ModalComponent],
  template: `
    <app-modal [title]="title()" size="md" (closed)="closed.emit()">
      <div class="stats">
        <div class="st st--ok"><b>{{ summary().sent }}</b><span>Sent</span></div>
        <div class="st st--q"><b>{{ summary().queued }}</b><span>Ready to send</span></div>
        <div class="st st--bad"><b>{{ summary().failed }}</b><span>Failed</span></div>
        <div class="st"><b>{{ summary().skipped }}</b><span>Skipped</span></div>
      </div>
      @if (summary().duplicate > 0) { <p class="note">{{ summary().duplicate }} already sent earlier (not repeated).</p> }
      @if (summary().skipped > 0) { <p class="note">Skipped: guardian phone number missing or invalid, or nothing is due.</p> }

      @if (summary().messages.length) {
        <p class="hint">WhatsApp sending is not automatic for this school. Tap <b>Open WhatsApp</b> for each guardian, press send, then it is marked done.</p>
        <ul class="list">
          @for (m of summary().messages; track m.outboxId) {
            <li [class.opened]="isOpened(m)">
              <div class="who"><b>{{ m.name || 'Guardian' }}</b><span>+{{ m.phone }}</span></div>
              <a class="wa" [href]="link(m)" target="_blank" rel="noopener" (click)="sent(m)">{{ isOpened(m) ? 'Opened ✓' : 'Open WhatsApp' }}</a>
            </li>
          }
        </ul>
      }
      <div footer><button type="button" class="b" (click)="closed.emit()">Done</button></div>
    </app-modal>
  `,
  styles: `
    .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: .6rem; }
    .st { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: .6rem; text-align: center; }
    .st b { display: block; font-size: 1.4rem; color: #0f172a; } .st span { font-size: .72rem; color: #64748b; font-weight: 600; }
    .st--ok { background: #f0fdf4; border-color: #bbf7d0; } .st--q { background: #eff6ff; border-color: #bfdbfe; } .st--bad { background: #fef2f2; border-color: #fecaca; }
    .note, .hint { font-size: .82rem; color: #475467; margin: .7rem 0 0; }
    .list { list-style: none; margin: .7rem 0 0; padding: 0; display: grid; gap: .45rem; max-height: 260px; overflow: auto; }
    .list li { display: flex; align-items: center; justify-content: space-between; gap: .8rem; border: 1px solid #e2e8f0; border-radius: 12px; padding: .5rem .7rem; }
    .who b { display: block; font-size: .88rem; } .who span { font-size: .76rem; color: #64748b; }
    .wa { background: #25d366; color: #fff; text-decoration: none; font-weight: 700; font-size: .8rem; padding: .4rem .8rem; border-radius: 999px; white-space: nowrap; }
    .opened { background: #f0fdf4; border-color: #bbf7d0 !important; }
    .b { padding: .55rem 1.2rem; border-radius: 10px; border: 1px solid #15803d; background: #16a34a; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
  `
})
export class SendResultComponent {
  private readonly comm = inject(CommunicationService);
  readonly title = input<string>('WhatsApp messages');
  readonly summary = input.required<SendSummary>();
  /** Optional override for recording a message as sent (the owner portal uses its own endpoint). */
  readonly markSent = input<((id: number) => void) | null>(null);
  readonly closed = output<void>();
  private readonly opened = signal<Set<number>>(new Set());

  protected isOpened(m: QueuedMessage): boolean { return this.opened().has(m.outboxId); }
  protected link(m: QueuedMessage): string { return waLink(m.phone, m.body); }

  protected sent(m: QueuedMessage): void {
    // Staff opened the chat: record it as sent so the message log stays accurate.
    this.opened.update((s) => new Set(s).add(m.outboxId));
    const custom = this.markSent();
    if (custom) custom(m.outboxId); else this.comm.markOutbox(m.outboxId, 'Sent').subscribe();
  }
}
