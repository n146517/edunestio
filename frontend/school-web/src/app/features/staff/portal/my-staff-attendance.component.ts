import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StaffService } from '../data/staff.service';
import { NotificationService } from '../../../core/services/notification.service';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { MyAttendance, StaffDay } from '../../../core/models/staff.models';

interface Cell { day: number; date: string; rec: StaffDay | null; sunday: boolean; future: boolean; today: boolean; }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Teacher marks their own Present/Absent for today and sees the month. The principal/admin is notified. */
@Component({
  selector: 'app-my-staff-attendance',
  imports: [DatePipe, FormsModule, ModalComponent],
  template: `
    <div class="ux">
      <header class="fx-head"><div><h1>My Attendance</h1><p>Mark yourself present or absent each day. The principal and admin are notified instantly. Your position decides your weekly off and late rule.</p></div></header>

      @if (data(); as d) {
        <section class="today card">
          <div>
            <small class="muted">TODAY · {{ now | date: 'EEEE, dd MMMM yyyy' }}{{ d.position_name ? ' · ' + d.position_name : '' }}</small>
            @if (d.shift_start) { <br /><small class="muted">Shift starts {{ d.shift_start.slice(0, 5) }} · marking Present after {{ d.grace_minutes }} min grace is saved as Late</small> }
            @if (d.today; as t) {
              <h2><span class="st st--{{ t.status.toLowerCase() }}" style="font-size:1rem">{{ label(t.status) }}</span></h2>
              <p class="muted">{{ t.check_in ? 'Check-in ' + t.check_in.slice(0, 5) : '' }}{{ t.remark ? ' · ' + t.remark : '' }}
                {{ t.source === 'Admin' ? ' · set by admin' : t.source === 'Leave' ? ' · approved leave' : '' }}</p>
            } @else if (d.today_is_sunday) {
              <h2>Weekly off 🌴</h2>
            } @else { <h2>Not marked yet</h2><p class="muted">Please mark your attendance for today.</p> }
          </div>
          @if (!d.self_attendance) {
            <p class="alert alert--warn" style="max-width:340px">Your attendance is marked by the admin for your position.</p>
          } @else if (!d.today_is_sunday && d.today?.source !== 'Admin' && d.today?.source !== 'Leave') {
            <div class="today__btns">
              <button type="button" class="btn btn--primary" (click)="open('Present')">✅ Present</button>
              <button type="button" class="btn" (click)="open('Late')">⏰ Late</button>
              <button type="button" class="btn" (click)="open('HalfDay')">🌓 Half day</button>
              <button type="button" class="btn btn--danger-ghost" style="margin-right:0" (click)="open('Absent')">❌ Absent</button>
            </div>
          }
        </section>

        <section class="kpis kpis--5">
          <article class="kpi kpi--green"><span class="kpi__ic">✅</span><div><small>Present</small><b>{{ d.summary.present }}</b><em>{{ monthName() }}</em></div></article>
          <article class="kpi kpi--amber"><span class="kpi__ic">⏰</span><div><small>Late / half day</small><b>{{ d.summary.late + d.summary.half_day }}</b><em>{{ d.summary.late }} late · {{ d.summary.half_day }} half</em></div></article>
          <article class="kpi kpi--red"><span class="kpi__ic">❌</span><div><small>Absent</small><b>{{ d.summary.absent }}</b><em>days</em></div></article>
          <article class="kpi kpi--violet"><span class="kpi__ic">🏖️</span><div><small>On leave</small><b>{{ d.summary.leave }}</b><em>approved</em></div></article>
          <article class="kpi kpi--slate"><span class="kpi__ic">📅</span><div><small>Working days</small><b>{{ d.summary.working_days }}</b><em>{{ d.days_per_week === 6 ? 'Mon–Sat' : 'Mon–Fri' }}</em></div></article>
        </section>

        <article class="card">
          <div class="card__head">
            <h3>{{ monthName() }} {{ year() }}</h3>
            <div class="row-gap">
              <button type="button" class="btn btn--sm" (click)="shift(-1)">‹ Prev</button>
              <button type="button" class="btn btn--sm" [disabled]="isCurrent()" (click)="shift(1)">Next ›</button>
            </div>
          </div>
          <div class="cal" role="grid" aria-label="Attendance calendar">
            @for (h of ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']; track h) { <div class="cal__h">{{ h }}</div> }
            @for (c of cells(); track $index) {
              @if (c) {
                <div class="cal__c" [class.cal__c--today]="c.today" [class.cal__c--sun]="c.sunday" [class.cal__c--future]="c.future"
                     [attr.data-s]="c.rec?.status ?? ''" [title]="c.rec ? label(c.rec.status) + (c.rec.remark ? ' · ' + c.rec.remark : '') : ''">
                  <b>{{ c.day }}</b>
                  <span>{{ c.rec ? short(c.rec.status) : (c.sunday ? 'Off' : '') }}</span>
                </div>
              } @else { <div></div> }
            }
          </div>
          <div class="legend2"><span class="l l--p"></span>Present <span class="l l--l"></span>Late/Half <span class="l l--a"></span>Absent <span class="l l--v"></span>Leave</div>
        </article>
      } @else { <div class="skeleton">Loading…</div> }

      @if (form(); as f) {
        <app-modal [title]="'Mark ' + label(f.status)" subtitle="This is sent to the principal and admin." size="sm" (closed)="form.set(null)">
          <form class="form" (ngSubmit)="save()" id="aform" novalidate>
            @if (f.status !== 'Absent') {
              <label>Check-in time<input type="time" name="t" [(ngModel)]="f.time" /></label>
            }
            <label>{{ f.status === 'Absent' || f.status === 'HalfDay' ? 'Reason' : 'Note (optional)' }} @if (f.status === 'Absent' || f.status === 'HalfDay') { <span class="req">*</span> }
              <textarea name="r" rows="3" maxlength="300" [(ngModel)]="f.remark" [class.bad]="touched() && !!err()" placeholder="e.g. Fever, family function"></textarea>
              @if (touched() && err()) { <small class="err">{{ err() }}</small> }</label>
          </form>
          <div footer>
            <button type="button" class="btn" (click)="form.set(null)">Cancel</button>
            <button type="submit" form="aform" class="btn btn--primary" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Confirm' }}</button>
          </div>
        </app-modal>
      }
    </div>
  `,
  styles: `
    .today { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; background: linear-gradient(135deg, #f0fdf4, #fff); }
    .today h2 { margin: .2rem 0; } .today__btns { display: flex; gap: .5rem; flex-wrap: wrap; }
    .cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: .4rem; }
    .cal__h { text-align: center; font-size: .7rem; font-weight: 800; color: #667085; text-transform: uppercase; padding: .3rem 0; }
    .cal__c { min-height: 62px; border: 1px solid #e5e9ef; border-radius: 12px; padding: .35rem .45rem; background: #fff; display: flex; flex-direction: column; justify-content: space-between; }
    .cal__c b { font-size: .84rem; } .cal__c span { font-size: .66rem; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; }
    .cal__c--sun { background: #f8fafc; color: #98a2b3; } .cal__c--future { opacity: .45; }
    .cal__c--today { border: 2px solid #16a34a; }
    .cal__c[data-s='Present'] { background: #ecfdf3; color: #067647; border-color: #abefc6; }
    .cal__c[data-s='Late'], .cal__c[data-s='HalfDay'] { background: #fffaeb; color: #b54708; border-color: #fedf89; }
    .cal__c[data-s='Absent'] { background: #fef3f2; color: #b42318; border-color: #fecdca; }
    .cal__c[data-s='Leave'] { background: #f4f3ff; color: #5925dc; border-color: #d9d6fe; }
    .legend2 { display: flex; gap: .5rem; align-items: center; margin-top: .8rem; font-size: .76rem; color: #667085; flex-wrap: wrap; }
    .l { width: 12px; height: 12px; border-radius: 4px; display: inline-block; margin-left: .6rem; } .l--p { background: #86efac; } .l--l { background: #fcd34d; } .l--a { background: #fca5a5; } .l--v { background: #c4b5fd; }
  `
})
export class MyStaffAttendanceComponent {
  private readonly api = inject(StaffService);
  private readonly notify = inject(NotificationService);

  protected readonly now = new Date();
  protected readonly data = signal<MyAttendance | null>(null);
  protected readonly year = signal(this.now.getFullYear());
  protected readonly month = signal(this.now.getMonth() + 1);
  protected readonly busy = signal(false);
  protected readonly touched = signal(false);
  protected readonly form = signal<{ status: string; time: string; remark: string } | null>(null);

  protected readonly monthName = computed(() => MONTHS[this.month() - 1]);
  protected readonly isCurrent = computed(() => this.year() === this.now.getFullYear() && this.month() === this.now.getMonth() + 1);

  protected readonly cells = computed<(Cell | null)[]>(() => {
    const d = this.data();
    if (!d) return [];
    const y = this.year(), m = this.month();
    const first = new Date(y, m - 1, 1);
    const lead = (first.getDay() + 6) % 7;
    const total = new Date(y, m, 0).getDate();
    const todayStr = this.now.toLocaleDateString('en-CA');
    const out: (Cell | null)[] = Array.from({ length: lead }, () => null);
    for (let day = 1; day <= total; day++) {
      const date = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      out.push({ day, date, rec: d.days.find((x) => x.date.slice(0, 10) === date) ?? null, sunday: new Date(y, m - 1, day).getDay() === 0 || (d.days_per_week <= 5 && new Date(y, m - 1, day).getDay() === 6), future: date > todayStr, today: date === todayStr });
    }
    return out;
  });

  constructor() { this.load(); }

  private load(): void { this.api.myAttendance(this.year(), this.month()).subscribe((d) => this.data.set(d)); }

  protected shift(n: number): void {
    let m = this.month() + n, y = this.year();
    if (m < 1) { m = 12; y--; } else if (m > 12) { m = 1; y++; }
    this.year.set(y); this.month.set(m);
    this.load();
  }

  protected label(s: string): string { return s === 'HalfDay' ? 'Half day' : s; }
  protected short(s: string): string { return s === 'HalfDay' ? 'Half' : s === 'Present' ? 'P' : s === 'Absent' ? 'A' : s === 'Late' ? 'Late' : 'Leave'; }

  protected open(status: string): void {
    this.touched.set(false);
    const t = new Date();
    this.form.set({ status, time: `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`, remark: '' });
  }

  protected err(): string | null {
    const f = this.form();
    if (!f) return null;
    if ((f.status === 'Absent' || f.status === 'HalfDay') && f.remark.trim().length < 3) return 'Please give a reason.';
    return null;
  }

  protected save(): void {
    const f = this.form();
    if (!f) return;
    this.touched.set(true);
    if (this.err()) return;
    this.busy.set(true);
    this.api.markMyAttendance({ Status: f.status, CheckIn: f.status === 'Absent' ? null : f.time, Remark: f.remark.trim() || null }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess) {
          const late = (r.data as { auto_late?: boolean } | null)?.auto_late;
          this.notify.success(late ? 'Saved as Late because you arrived after the shift start time. The admin has been notified.' : 'Attendance saved. The principal and admin have been notified.'); this.form.set(null); this.year.set(this.now.getFullYear()); this.month.set(this.now.getMonth() + 1); this.load(); }
        else this.notify.error(r.resultCodeDescription ?? 'Could not save attendance.');
      },
      error: () => this.busy.set(false)
    });
  }
}
