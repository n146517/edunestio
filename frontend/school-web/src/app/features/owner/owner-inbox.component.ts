import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { OwnerService } from './data/owner.service';
import { BillingMessage, BillingNotification } from '../../core/models/billing.models';
import { waLink } from '../billing/billing.util';

type Tab = 'notifications' | 'messages';

/** Owner notifications (overdue, expired, payment received) and the WhatsApp messages waiting to be sent to schools. */
@Component({
  selector: 'app-owner-inbox',
  imports: [DatePipe, FormsModule, RouterLink],
  template: `
    <section class="ux">
      <div class="fx-head">
        <div><h1>Notifications</h1><p>Who is late with payment, what expired, and payments received.</p></div>
        @if (tab() === 'notifications' && unread() > 0) { <button type="button" class="btn wr" (click)="readAll()">Mark all as read</button> }
      </div>
      <div class="tabs">
        <button type="button" [class.on]="tab() === 'notifications'" (click)="setTab('notifications')">Notifications @if (unread() > 0) { <span class="dotbadge">{{ unread() }}</span> }</button>
        <button type="button" [class.on]="tab() === 'messages'" (click)="setTab('messages')">WhatsApp messages</button>
      </div>

      @if (tab() === 'notifications') {
        <div class="card">
          <ul class="rows">
            @for (n of notes(); track n.notification_id) {
              <li [class.unread]="!n.is_read" (click)="read(n)">
                <span class="nic">{{ icon(n.severity) }}</span>
                <div><b>{{ n.title }}</b><small>{{ n.body }}</small><small>{{ n.created_at | date: 'dd MMM yyyy, hh:mm a' }}</small></div>
                <a class="btn btn--sm" [routerLink]="['/owner/schools', n.tenant_id]" (click)="$event.stopPropagation()">Open school</a>
              </li>
            } @empty { <li class="muted pad">No notifications yet.</li> }
          </ul>
        </div>
      } @else {
        <div class="filters">
          <label>Status
            <select [(ngModel)]="status" (ngModelChange)="loadMessages()"><option value="">All</option><option value="Pending">Ready to send</option><option value="Sent">Sent</option><option value="Failed">Failed</option><option value="Skipped">Skipped (no number)</option></select></label>
          <label>School<input type="search" [(ngModel)]="search" (keyup.enter)="loadMessages()" placeholder="School name or phone" /></label>
        </div>
        <div class="card">
          <p class="hint" style="margin:0 0 .6rem">With the Manual WhatsApp provider the messages wait here. Tap <b>Open WhatsApp</b>, press send, and it is marked as sent. Configure the WhatsApp Cloud provider to send them automatically.</p>
          <div class="tablewrap"><table class="tbl">
            <thead><tr><th>School</th><th>To</th><th>Message</th><th>Status</th><th>Created</th><th class="r"></th></tr></thead>
            <tbody>
              @for (m of messages(); track m.outbox_id) {
                <tr>
                  <td><a [routerLink]="['/owner/schools', m.tenant_id]">{{ m.school_name }}</a></td>
                  <td>{{ m.phone ? '+' + m.phone : '-' }}<br /><small class="muted">{{ m.recipient_name }}</small></td>
                  <td class="msg" [title]="m.body">{{ m.body }}</td>
                  <td><span class="st st--{{ m.status.toLowerCase() }}">{{ m.status }}</span>@if (m.error) { <br /><small class="muted">{{ m.error }}</small> }</td>
                  <td>{{ m.created_at | date: 'dd MMM, hh:mm a' }}</td>
                  <td class="acts">
                    @if (m.phone && m.status !== 'Sent') { <a class="btn btn--sm btn--wa" [href]="link(m)" target="_blank" rel="noopener" (click)="sent(m)">Open WhatsApp</a> }
                  </td>
                </tr>
              } @empty { <tr><td colspan="6" class="pad muted">No WhatsApp messages.</td></tr> }
            </tbody>
          </table></div>
        </div>
      }
    </section>
  `,
  styles: `
    .dotbadge { background: #ef4444; color: #fff; border-radius: 999px; font-size: .66rem; padding: 0 .4rem; margin-left: .25rem; }
    .rows li { padding: .7rem .5rem; cursor: default; } .rows li.unread { background: #f0fdf4; cursor: pointer; border-radius: 10px; }
    .rows li small { display: block; } .nic { font-size: 1.3rem; flex: none; }
  `
})
export class OwnerInboxComponent {
  private readonly api = inject(OwnerService);
  protected readonly tab = signal<Tab>('notifications');
  protected readonly notes = signal<BillingNotification[]>([]);
  protected readonly messages = signal<BillingMessage[]>([]);
  protected readonly unread = signal(0);
  protected status = '';
  protected search = '';

  constructor() { this.loadNotes(); }

  protected setTab(t: Tab): void { this.tab.set(t); if (t === 'messages') this.loadMessages(); else this.loadNotes(); }
  protected icon(sev: string): string { return sev === 'danger' ? '⛔' : sev === 'warning' ? '⚠️' : sev === 'success' ? '✅' : 'ℹ️'; }
  protected link(m: BillingMessage): string { return waLink(m.phone ?? '', m.body); }

  private loadNotes(): void {
    this.api.notifications({ pageSize: 50 }).subscribe((p) => { this.notes.set(p?.items ?? []); this.unread.set(p?.unread_count ?? 0); });
  }

  protected loadMessages(): void {
    this.api.messages({ status: this.status, search: this.search.trim(), pageSize: 50 }).subscribe((p) => this.messages.set(p?.items ?? []));
  }

  protected read(n: BillingNotification): void {
    if (n.is_read) return;
    this.api.readNotification(n.notification_id).subscribe(() => {
      this.notes.update((l) => l.map((x) => x.notification_id === n.notification_id ? { ...x, is_read: true } : x));
      this.unread.update((u) => Math.max(0, u - 1));
    });
  }

  protected readAll(): void {
    this.api.readAllNotifications().subscribe(() => { this.notes.update((l) => l.map((x) => ({ ...x, is_read: true }))); this.unread.set(0); });
  }

  protected sent(m: BillingMessage): void {
    this.api.markMessage(m.outbox_id, 'Sent').subscribe(() => this.messages.update((l) => l.map((x) => x.outbox_id === m.outbox_id ? { ...x, status: 'Sent' } : x)));
  }
}
