import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HolidayService } from './data/holiday.service';
import { AuthStore } from '../../core/auth/auth.store';
import { NotificationService } from '../../core/services/notification.service';
import { ConfirmService } from '../../shared/ui/confirm.service';
import { ModalComponent } from '../../shared/ui/modal.component';
import { SendResultComponent } from '../communication/ui/send-result.component';
import { Holiday, HolidayAudience, HolidayType } from '../../core/models/ops.models';
import { SendSummary } from '../../core/models/school.models';

interface Form { id: number | null; title: string; type: HolidayType; start: string; end: string; audience: HolidayAudience; description: string; notify: boolean; emergency: boolean; }
interface Cell { day: number; date: string; holiday: Holiday | null; off: boolean; today: boolean; }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PRESETS = [
  { title: 'Republic Day', md: '01-26', type: 'Public' as HolidayType }, { title: 'Independence Day', md: '08-15', type: 'Public' as HolidayType },
  { title: 'Gandhi Jayanti', md: '10-02', type: 'Public' as HolidayType }, { title: 'Christmas', md: '12-25', type: 'Public' as HolidayType },
  { title: 'Teachers\' Day', md: '09-05', type: 'School' as HolidayType }, { title: 'Children\'s Day', md: '11-14', type: 'School' as HolidayType }
];

/** School holiday calendar for the year. Admin adds holidays (or an emergency holiday) and everyone is told. */
@Component({
  selector: 'app-holidays',
  imports: [DatePipe, FormsModule, ModalComponent, SendResultComponent],
  templateUrl: './holidays.component.html',
  styles: `
    .yr { display: flex; align-items: center; gap: .5rem; } .yr b { font-size: 1.25rem; min-width: 64px; text-align: center; }
    .months { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: .9rem; }
    .mon { border: 1px solid #e5e9ef; border-radius: 16px; padding: .7rem .8rem; background: #fff; }
    .mon h4 { margin: 0 0 .4rem; font-size: .84rem; display: flex; justify-content: space-between; } .mon h4 small { color: #667085; font-weight: 600; }
    .grid7 { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; text-align: center; font-size: .7rem; }
    .grid7 .h { color: #98a2b3; font-weight: 800; padding-bottom: 2px; }
    .d { height: 24px; line-height: 24px; border-radius: 7px; color: #344054; cursor: default; }
    .d.off { color: #98a2b3; } .d.today { outline: 2px solid #16a34a; outline-offset: -2px; font-weight: 800; }
    .d[data-t='Public'] { background: #dbeafe; color: #1d4ed8; font-weight: 800; cursor: pointer; }
    .d[data-t='School'] { background: #dcfce7; color: #166534; font-weight: 800; cursor: pointer; }
    .d[data-t='Vacation'] { background: #fef3c7; color: #92400e; font-weight: 800; cursor: pointer; }
    .d[data-t='Emergency'] { background: #fee2e2; color: #b91c1c; font-weight: 800; cursor: pointer; }
    .legend { display: flex; gap: 1rem; flex-wrap: wrap; font-size: .78rem; color: #667085; margin: .7rem 0 0; } .legend i { display: inline-block; width: 12px; height: 12px; border-radius: 4px; margin-right: .3rem; vertical-align: -2px; }
    .hrow { display: flex; gap: .9rem; align-items: center; padding: .7rem .2rem; border-bottom: 1px solid #f0f2f5; } .hrow:last-child { border: none; }
    .hrow.flash { background: #f0fdf4; border-radius: 12px; }
    .date { flex: none; width: 58px; height: 58px; border-radius: 14px; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #fff; }
    .date b { font-size: 1.3rem; line-height: 1; } .date span { font-size: .66rem; text-transform: uppercase; letter-spacing: .08em; }
    .date[data-t='Public'] { background: linear-gradient(160deg, #1d4ed8, #60a5fa); } .date[data-t='School'] { background: linear-gradient(160deg, #166534, #22c55e); }
    .date[data-t='Vacation'] { background: linear-gradient(160deg, #b45309, #f59e0b); } .date[data-t='Emergency'] { background: linear-gradient(160deg, #b91c1c, #f87171); }
    .info { flex: 1; min-width: 0; } .info b { font-size: .98rem; } .info p { margin: .1rem 0; font-size: .8rem; color: #667085; }
    .types { display: flex; gap: .4rem; flex-wrap: wrap; }
    .tp { appearance: none; border: 1.5px solid #d0d5dd; background: #fff; border-radius: 999px; padding: .3rem .8rem; font: inherit; font-size: .8rem; font-weight: 700; cursor: pointer; color: #475467; }
    .tp.on { border-color: #16a34a; background: #f0fdf4; color: #14532d; } .tp.on.em { border-color: #dc2626; background: #fef2f2; color: #b91c1c; }
    .presets { display: flex; gap: .35rem; flex-wrap: wrap; margin-top: .4rem; }
  `
})
export class HolidaysComponent {
  private readonly api = inject(HolidayService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  protected readonly store = inject(AuthStore);

  protected readonly canManage = this.store.hasPermission('holiday.manage');
  protected readonly months = MONTHS;
  protected readonly presets = PRESETS;
  protected readonly types: HolidayType[] = ['Public', 'School', 'Vacation', 'Emergency'];
  protected readonly today = new Date().toLocaleDateString('en-CA');

  protected readonly year = signal(new Date().getFullYear());
  protected readonly items = signal<Holiday[]>([]);
  protected readonly busy = signal(false);
  protected readonly touched = signal(false);
  protected readonly form = signal<Form | null>(null);
  protected readonly result = signal<{ title: string; summary: SendSummary } | null>(null);
  protected readonly flash = signal<number | null>(null);

  protected readonly totalDays = computed(() => this.items().reduce((s, h) => s + h.days, 0));
  protected readonly upcoming = computed(() => this.items().filter((h) => h.end_date.slice(0, 10) >= this.today));
  protected readonly next = computed(() => this.upcoming().at(0) ?? null);
  protected readonly daysToNext = computed(() => {
    const n = this.next();
    if (!n) return null;
    const s = n.start_date.slice(0, 10) > this.today ? n.start_date.slice(0, 10) : this.today;
    return Math.round((new Date(s + 'T00:00:00').getTime() - new Date(this.today + 'T00:00:00').getTime()) / 86400000);
  });

  /** 12 mini calendars for the year. */
  protected readonly cal = computed(() => {
    const y = this.year();
    const byDate = new Map<string, Holiday>();
    for (const h of this.items()) {
      for (let d = new Date(h.start_date.slice(0, 10) + 'T00:00:00'); d <= new Date(h.end_date.slice(0, 10) + 'T00:00:00'); d.setDate(d.getDate() + 1)) {
        const k = d.toLocaleDateString('en-CA');
        const cur = byDate.get(k);
        if (!cur || h.holiday_type === 'Emergency') byDate.set(k, h);
      }
    }
    return MONTHS.map((name, mi) => {
      const first = new Date(y, mi, 1);
      const lead = (first.getDay() + 6) % 7;
      const total = new Date(y, mi + 1, 0).getDate();
      const cells: (Cell | null)[] = Array.from({ length: lead }, () => null);
      let count = 0;
      for (let day = 1; day <= total; day++) {
        const date = `${y}-${String(mi + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const h = byDate.get(date) ?? null;
        if (h) count++;
        cells.push({ day, date, holiday: h, off: new Date(y, mi, day).getDay() === 0, today: date === this.today });
      }
      return { name, cells, count };
    });
  });

  constructor() { this.load(); }

  protected load(): void { this.api.holidays({ year: this.year() }).subscribe((h) => this.items.set(h)); }
  protected shiftYear(n: number): void { this.year.update((y) => y + n); this.load(); }
  protected d10(v: string | null | undefined): string { return v ? v.slice(0, 10) : ''; }
  protected audienceLabel(a: string): string { return a === 'All' ? 'Everyone' : a === 'Students' ? 'Students & guardians' : 'Staff'; }
  protected typeIcon(t: string): string { return t === 'Emergency' ? '🚨' : t === 'Public' ? '🏛️' : t === 'Vacation' ? '🏖️' : '🏫'; }

  protected pick(c: Cell | null): void { if (c?.holiday) { this.flash.set(c.holiday.holiday_id); document.getElementById('h' + c.holiday.holiday_id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => this.flash.set(null), 2500); } }

  // ---------------- add / edit ----------------
  protected openNew(emergency = false): void {
    this.touched.set(false);
    const start = emergency ? this.today : '';
    this.form.set({ id: null, title: '', type: emergency ? 'Emergency' : 'School', start, end: start, audience: 'All', description: '', notify: emergency, emergency });
  }

  protected openEdit(h: Holiday): void {
    this.touched.set(false);
    this.form.set({ id: h.holiday_id, title: h.title, type: h.holiday_type, start: this.d10(h.start_date), end: this.d10(h.end_date), audience: h.applies_to, description: h.description ?? '', notify: false, emergency: h.holiday_type === 'Emergency' });
  }

  protected preset(f: Form, p: { title: string; md: string; type: HolidayType }): void { f.title = p.title; f.type = p.type; f.start = `${this.year()}-${p.md}`; f.end = f.start; }
  protected onStart(f: Form): void { if (!f.end || f.end < f.start) f.end = f.start; }

  protected errors(f: Form): Record<string, string> {
    const e: Record<string, string> = {};
    if (!f.title.trim()) e['title'] = 'Enter the holiday name or reason.'; else if (f.title.length > 200) e['title'] = 'Max 200 characters.';
    if (!f.start) e['start'] = 'Choose the first day.';
    if (f.start && f.end && f.end < f.start) e['end'] = 'End date cannot be before the start date.';
    else if (f.start && f.end && (new Date(f.end).getTime() - new Date(f.start).getTime()) / 86400000 > 120) e['end'] = 'A holiday cannot be longer than 120 days.';
    if (f.description.length > 500) e['description'] = 'Max 500 characters.';
    return e;
  }

  protected async save(): Promise<void> {
    const f = this.form();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.errors(f)).length) return;
    if (f.notify) {
      const c = await this.confirm.ask({
        title: f.emergency ? 'Send emergency holiday to everyone?' : 'Notify everyone about this holiday?',
        message: `${this.audienceLabel(f.audience)} will get an in-app notification and a WhatsApp message (guardians and staff phone numbers).`,
        confirmText: 'Save and notify'
      });
      if (!c.ok) return;
    }
    this.busy.set(true);
    this.api.saveHoliday({ HolidayId: f.id, Title: f.title.trim(), Description: f.description.trim() || null, StartDate: f.start, EndDate: f.end || f.start, HolidayType: f.type, AppliesTo: f.audience, Notify: f.notify }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (!r.isSuccess || !r.data) { this.notify.error(r.resultCodeDescription ?? 'Failed.'); return; }
        this.form.set(null);
        this.year.set(Number(f.start.slice(0, 4)));
        this.load();
        this.notify.success(f.id ? 'Holiday updated.' : 'Holiday added.');
        if (r.data.whatsapp) this.result.set({ title: f.title, summary: r.data.whatsapp });
      },
      error: () => this.busy.set(false)
    });
  }

  protected async remove(h: Holiday): Promise<void> {
    const c = await this.confirm.ask({ title: `Remove “${h.title}”?`, message: 'The day becomes a normal working day again.', confirmText: 'Remove holiday', danger: true });
    if (!c.ok) return;
    let tell = false;
    if (h.notified_at && h.end_date.slice(0, 10) >= this.today) {
      const t = await this.confirm.ask({ title: 'Tell everyone it is cancelled?', message: 'This holiday was announced. Send a "holiday cancelled" message on WhatsApp and in the app?', confirmText: 'Yes, notify', cancelText: 'No, just remove' });
      tell = t.ok;
    }
    this.api.deleteHoliday(h.holiday_id, tell).subscribe((r) => {
      if (!r.isSuccess) { this.notify.error(r.resultCodeDescription ?? 'Failed.'); return; }
      this.notify.success('Holiday removed.');
      this.load();
      if (r.data?.whatsapp) this.result.set({ title: 'Holiday cancelled', summary: r.data.whatsapp });
    });
  }
}
