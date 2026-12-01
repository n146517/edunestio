import { Component, DestroyRef, ElementRef, HostListener, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { StaffService } from '../features/staff/data/staff.service';
import { Inbox, InboxItem } from '../core/models/staff.models';

/**
 * Header bell: unread count + dropdown of in-app notifications (refreshes every 45 seconds).
 * The dropdown closes on a click anywhere else, on Escape and whenever the user moves to another page.
 */
@Component({
  selector: 'app-inbox-bell',
  imports: [DatePipe],
  template: `
    <div class="bell">
      <button type="button" class="bell__btn" (click)="toggle()" [attr.aria-expanded]="open()" aria-label="Notifications">
        <span aria-hidden="true">🔔</span>
        @if ((data()?.unread ?? 0) > 0) { <span class="bell__badge">{{ (data()!.unread > 99) ? '99+' : data()!.unread }}</span> }
      </button>
      @if (open()) {
        <div class="bell__panel" role="dialog" aria-label="Notifications">
          <div class="bell__head">
            <b>Notifications</b>
            @if ((data()?.unread ?? 0) > 0) { <button type="button" class="bell__link" (click)="readAll()">Mark all read</button> }
          </div>
          <ul>
            @for (n of data()?.items; track n.notification_id) {
              <li [class.unread]="!n.is_read" (click)="go(n)" tabindex="0" (keydown.enter)="go(n)">
                <span class="bell__ic">{{ icon(n.type) }}</span>
                <div><b>{{ n.title }}</b>@if (n.body) { <p>{{ n.body }}</p> }<small>{{ n.created_at | date: 'dd MMM, hh:mm a' }}</small></div>
              </li>
            } @empty { <li class="empty">You are all caught up.</li> }
          </ul>
        </div>
      }
    </div>
  `,
  styles: `
    .bell { position: relative; }
    .bell__btn { position: relative; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.2); color: #fff; width: 36px; height: 36px; border-radius: 12px; cursor: pointer; font-size: 1rem; }
    .bell__btn:hover { background: rgba(255,255,255,.22); }
    .bell__badge { position: absolute; top: -6px; right: -6px; background: #ef4444; color: #fff; font-size: .62rem; font-weight: 800; min-width: 18px; height: 18px; border-radius: 999px; display: grid; place-items: center; padding: 0 4px; border: 2px solid #065f46; }
    .bell__panel { position: absolute; right: 0; top: 46px; width: 360px; max-width: 92vw; background: #fff; color: #0f172a; border-radius: 16px; box-shadow: 0 20px 50px rgba(2,6,23,.3); z-index: 1500; overflow: hidden; }
    .bell__head { display: flex; justify-content: space-between; align-items: center; padding: .8rem 1rem; border-bottom: 1px solid #eef1f5; }
    .bell__link { background: none; border: none; color: #16a34a; font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
    ul { list-style: none; margin: 0; padding: 0; max-height: 420px; overflow: auto; }
    li { display: flex; gap: .7rem; padding: .7rem 1rem; border-bottom: 1px solid #f2f4f7; cursor: pointer; }
    li:hover { background: #f8fafc; } li.unread { background: #f0fdf4; }
    li.empty { justify-content: center; color: #667085; cursor: default; padding: 1.6rem; }
    .bell__ic { font-size: 1.2rem; flex: none; }
    li b { font-size: .86rem; display: block; } li p { margin: .15rem 0; font-size: .8rem; color: #475467; } li small { color: #98a2b3; font-size: .72rem; }
  `
})
export class InboxBellComponent {
  private readonly api = inject(StaffService);
  private readonly router = inject(Router);
  protected readonly data = signal<Inbox | null>(null);
  protected readonly open = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  constructor() {
    this.refresh();
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => { this.open.set(false); this.refresh(); });
    const t = setInterval(() => this.refresh(), 45000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(e: Event): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }
  @HostListener('document:keydown.escape')
  protected onEscape(): void { this.open.set(false); }
  private refresh(): void { this.api.inbox(20).subscribe({ next: (d) => this.data.set(d), error: () => undefined }); }

  protected toggle(): void { this.open.update((v) => !v); if (this.open()) this.refresh(); }

  protected icon(type: string): string {
    return type === 'TeacherLeave' ? '🏖️' : type === 'TeacherAttendance' ? '🗓️' : type === 'Salary' ? '💰' : '🔔';
  }

  protected go(n: InboxItem): void {
    if (!n.is_read) this.api.readOne(n.notification_id).subscribe(() => this.refresh());
    this.open.set(false);
    if (n.link) void this.router.navigateByUrl(n.link);
  }

  protected readAll(): void { this.api.readAll().subscribe(() => this.refresh()); }
}