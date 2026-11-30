import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { StaffService } from '../data/staff.service';
import { NotificationService } from '../../../core/services/notification.service';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { AttReport, Position, Sheet, SheetRow } from '../../../core/models/staff.models';

interface Row extends SheetRow { newStatus: string; newTime: string; newRemark: string; origStatus: string; origTime: string; origRemark: string; }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Admin view of teacher attendance: see who marked themselves, edit any day, monthly report. */
@Component({
  selector: 'app-staff-attendance-admin',
  imports: [FormsModule],
  template: `
    <article class="card">
      <div class="card__head">
        <div><h3>Daily attendance</h3><p class="muted">Staff mark themselves (unless their position says the admin marks them). You can correct any entry; they are notified.</p></div>
        <div class="row-gap">
          <button type="button" class="btn btn--sm" (click)="shiftDay(-1)">‹</button>
          <select [ngModel]="pos()" (ngModelChange)="pos.set($event); load(); loadReport()" aria-label="Position"><option [ngValue]="null">All positions</option>@for (p of positions(); track p.position_id) { <option [ngValue]="p.position_id">{{ p.name }}</option> }</select>
          <input type="date" [ngModel]="date()" (ngModelChange)="setDate($event)" [max]="today" aria-label="Date" />
          <button type="button" class="btn btn--sm" [disabled]="date() >= today" (click)="shiftDay(1)">›</button>
          <button type="button" class="btn btn--sm" (click)="setDate(today)">Today</button>
        </div>
      </div>

      @if (sheet(); as s) {
        @if (s.is_sunday) { <p class="alert alert--warn">Sunday is a holiday, attendance is not taken.</p> }
        <div class="chips">
          <span class="chip chip--ok">Present {{ s.summary.present }}</span><span class="chip chip--warn">Late {{ s.summary.late }}</span>
          <span class="chip chip--warn">Half day {{ s.summary.half_day }}</span><span class="chip chip--due">Absent {{ s.summary.absent }}</span>
          <span class="chip chip--info">Leave {{ s.summary.leave }}</span><span class="chip">Not marked {{ unmarked() }}</span>
        </div>
        <div class="tablewrap">
          <table class="tbl">
            <thead><tr><th>Staff</th><th>Status</th><th>Check-in</th><th>Remark</th><th>Marked by</th></tr></thead>
            <tbody>
              @for (r of rows(); track r.teacher_id) {
                <tr [class.row-pick]="dirty(r)">
                  <td><b>{{ r.first_name }} {{ r.last_name }}</b><br /><small class="muted">{{ r.employee_code }} · {{ r.position_name || r.designation || 'Staff' }}</small></td>
                  <td>
                    <select [(ngModel)]="r.newStatus" [name]="'s' + r.teacher_id" [disabled]="s.is_sunday || r.off_day" [attr.aria-label]="'Status of ' + r.first_name">
                      <option value="">— Not marked —</option><option value="Present">Present</option><option value="Late">Late</option>
                      <option value="HalfDay">Half day</option><option value="Absent">Absent</option><option value="Leave">Leave</option>
                    </select>
                    @if (r.off_day && !s.is_sunday) { <small class="muted" style="display:block">Weekly off</small> }
                    @if (r.on_leave && r.newStatus !== 'Leave') { <small class="err" style="display:block">Has approved leave today</small> }
                  </td>
                  <td><input type="time" [(ngModel)]="r.newTime" [name]="'t' + r.teacher_id" [disabled]="s.is_sunday || r.off_day || r.newStatus === 'Absent' || r.newStatus === 'Leave' || !r.newStatus" /></td>
                  <td><input type="text" maxlength="300" [(ngModel)]="r.newRemark" [name]="'r' + r.teacher_id" [disabled]="s.is_sunday || r.off_day || !r.newStatus" placeholder="Optional" /></td>
                  <td>@if (r.source) { <span class="chip" [class.chip--ok]="r.source === 'Self'" [class.chip--info]="r.source !== 'Self'">{{ r.source === 'Self' ? 'Teacher' : r.source }}</span> } @else { — }</td>
                </tr>
              } @empty { <tr><td colspan="5" class="muted pad">No active staff for this selection.</td></tr> }
            </tbody>
          </table>
        </div>
        <div class="row-gap" style="margin-top:.8rem;justify-content:space-between">
          <button type="button" class="btn" [disabled]="s.is_sunday" (click)="markRest()">Mark all unmarked as Present</button>
          <button type="button" class="btn btn--primary" [disabled]="busy() || !changed() || s.is_sunday" (click)="save()">💾 Save {{ changed() ? '(' + changed() + ')' : '' }}</button>
        </div>
      } @else { <div class="skeleton">Loading…</div> }
    </article>

    <article class="card">
      <div class="card__head">
        <div><h3>Monthly report</h3><p class="muted">Counts per teacher</p></div>
        <div class="row-gap">
          <select [ngModel]="month()" (ngModelChange)="month.set(+$event); loadReport()" aria-label="Month">@for (m of months; track $index) { <option [ngValue]="$index + 1">{{ m }}</option> }</select>
          <input type="number" class="yr" [ngModel]="year()" (ngModelChange)="year.set(+$event); loadReport()" min="2020" max="2100" aria-label="Year" />
        </div>
      </div>
      @if (report(); as r) {
        <div class="tablewrap"><table class="tbl">
          <thead><tr><th>Staff</th><th class="r">Working days</th><th class="r">Present</th><th class="r">Late</th><th class="r">Half day</th><th class="r">Absent</th><th class="r">Leave</th></tr></thead>
          <tbody>
            @for (x of r.items; track x.teacher_id) {
              <tr><td><b>{{ x.first_name }} {{ x.last_name }}</b> <small class="muted">{{ x.position_name }}</small></td>
                <td class="r">{{ x.working_days }}</td><td class="r">{{ x.present }}</td><td class="r">{{ x.late }}</td><td class="r">{{ x.half_day }}</td>
                <td class="r"><b [style.color]="x.absent ? '#b42318' : ''">{{ x.absent }}</b></td><td class="r">{{ x.leave }}</td></tr>
            } @empty { <tr><td colspan="7" class="muted pad">No data.</td></tr> }
          </tbody></table></div>
        <p class="hint">Working days count only up to today and follow each position's work week.</p>
      }
    </article>
  `,
  styles: `.chips { display: flex; gap: .4rem; flex-wrap: wrap; margin-bottom: .8rem; } .yr { width: 90px; } td select, td input[type=text], td input[type=time] { width: 100%; }`
})
export class StaffAttendanceAdminComponent {
  private readonly api = inject(StaffService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);

  protected readonly today = new Date().toLocaleDateString('en-CA');
  protected readonly months = MONTHS;
  protected readonly date = signal(this.today);
  protected readonly sheet = signal<Sheet | null>(null);
  protected readonly rows = signal<Row[]>([]);
  protected readonly busy = signal(false);
  protected readonly year = signal(new Date().getFullYear());
  protected readonly month = signal(new Date().getMonth() + 1);
  protected readonly report = signal<AttReport | null>(null);
  protected readonly positions = signal<Position[]>([]);
  protected readonly pos = signal<number | null>(null);
  protected readonly unmarked = computed(() => this.sheet() ? this.sheet()!.items.filter((r) => !r.status).length : 0);

  constructor() { this.api.positions(true).subscribe((p) => this.positions.set(p?.items ?? [])); this.load(); this.loadReport(); }

  protected setDate(v: string): void { if (!v || v > this.today) return; this.date.set(v); this.load(); }
  protected shiftDay(n: number): void { const d = new Date(this.date() + 'T00:00:00'); d.setDate(d.getDate() + n); this.setDate(d.toLocaleDateString('en-CA')); }

  protected load(): void {
    this.sheet.set(null);
    this.api.sheet(this.date(), this.pos()).subscribe((s) => {
      this.sheet.set(s);
      this.rows.set((s?.items ?? []).map((r) => {
        const t = r.check_in ? r.check_in.slice(0, 5) : '';
        return { ...r, newStatus: r.status ?? '', newTime: t, newRemark: r.remark ?? '', origStatus: r.status ?? '', origTime: t, origRemark: r.remark ?? '' };
      }));
    });
  }

  protected dirty(r: Row): boolean { return !!r.newStatus && (r.newStatus !== r.origStatus || r.newTime !== r.origTime || r.newRemark !== r.origRemark); }
  protected changed(): number { return this.rows().filter((r) => this.dirty(r)).length; }

  protected markRest(): void {
    for (const r of this.rows()) if (!r.newStatus && !r.off_day) r.newStatus = r.on_leave ? 'Leave' : 'Present';
    this.rows.set([...this.rows()]);
  }

  protected async save(): Promise<void> {
    const dirty = this.rows().filter((r) => this.dirty(r));
    if (!dirty.length) return;
    const absent = dirty.filter((r) => r.newStatus === 'Absent').length;
    const c = await this.confirm.ask({
      title: 'Save attendance?',
      message: `${dirty.length} staff member(s) will be updated for ${this.date()}${absent ? ` (${absent} marked absent)` : ''}. They will be notified of the change.`,
      confirmText: 'Save'
    });
    if (!c.ok) return;
    this.busy.set(true);
    this.api.saveSheet(this.date(), dirty.map((r) => ({ TeacherId: r.teacher_id, Status: r.newStatus, CheckIn: r.newTime || null, Remark: r.newRemark.trim() || null }))).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Attendance saved.'); this.load(); this.loadReport(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected loadReport(): void { this.api.attReport(this.year(), this.month(), this.pos()).subscribe((r) => this.report.set(r)); }
}
