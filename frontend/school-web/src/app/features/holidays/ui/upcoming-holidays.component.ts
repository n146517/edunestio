import { Component, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HolidayService } from '../data/holiday.service';
import { Holiday } from '../../../core/models/ops.models';

/** Small "upcoming holidays" strip for dashboards and the student portal. Hides itself when nothing is coming up. */
@Component({
  selector: 'app-upcoming-holidays',
  imports: [DatePipe, RouterLink],
  template: `
    @if (items().length) {
      <section class="uh" aria-label="Upcoming holidays">
        <div class="uh__head"><b>🎉 Upcoming holidays</b><a routerLink="/holidays">View calendar</a></div>
        <div class="uh__row">
          @for (h of items(); track h.holiday_id) {
            <div class="uh__i" [attr.data-t]="h.holiday_type">
              <span class="uh__d"><b>{{ h.start_date | date: 'dd' }}</b>{{ h.start_date | date: 'MMM' }}</span>
              <div><strong>{{ h.holiday_type === 'Emergency' ? '🚨 ' : '' }}{{ h.title }}</strong>
                <small>{{ h.days > 1 ? h.days + ' days · till ' + (h.end_date | date: 'dd MMM') : (h.start_date | date: 'EEEE') }}</small></div>
            </div>
          }
        </div>
      </section>
    }
  `,
  styles: `
    .uh { background: #fff; border: 1px solid #e5e9ef; border-radius: 18px; padding: .8rem 1rem; margin-bottom: 1rem; box-shadow: 0 1px 2px rgba(16,24,40,.06), 0 6px 20px rgba(16,24,40,.05); }
    .uh__head { display: flex; justify-content: space-between; align-items: center; margin-bottom: .55rem; font-size: .92rem; } .uh__head a { font-size: .8rem; font-weight: 700; color: #16a34a; text-decoration: none; }
    .uh__row { display: flex; gap: .7rem; overflow-x: auto; padding-bottom: .2rem; }
    .uh__i { display: flex; gap: .6rem; align-items: center; min-width: 210px; padding: .5rem .7rem; border-radius: 14px; background: #f8fafc; border: 1px solid #eef1f5; }
    .uh__i[data-t='Emergency'] { background: #fef2f2; border-color: #fecaca; }
    .uh__d { width: 44px; height: 44px; border-radius: 12px; background: #16a34a; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: .6rem; text-transform: uppercase; letter-spacing: .06em; flex: none; }
    .uh__d b { font-size: 1.05rem; line-height: 1; } .uh__i[data-t='Emergency'] .uh__d { background: #dc2626; } .uh__i[data-t='Public'] .uh__d { background: #2563eb; } .uh__i[data-t='Vacation'] .uh__d { background: #d97706; }
    strong { display: block; font-size: .86rem; } small { color: #667085; font-size: .74rem; }
  `
})
export class UpcomingHolidaysComponent {
  private readonly api = inject(HolidayService);
  readonly limit = input(4);
  protected readonly items = signal<Holiday[]>([]);
  constructor() { this.api.holidays({ upcoming: true, limit: 4 }).subscribe({ next: (h) => this.items.set(h.slice(0, 4)), error: () => undefined }); }
}
