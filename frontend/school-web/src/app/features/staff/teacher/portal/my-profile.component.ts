import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { StaffService } from '../../data/staff.service';
import { TeacherDetail } from '../../../../core/models/school.models';
import { MyAttendance } from '../../../../core/models/staff.models';

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The signed-in teacher's own profile: details, subjects, class, weekly timetable. */
@Component({
  selector: 'app-teacher-profile',
  imports: [DatePipe, RouterLink],
  template: `
    <div class="ux">
      <header class="fx-head"><div><h1>My Profile</h1><p>Your details, position, leave balance{{ teaching() ? ', classes and weekly timetable' : '' }}.</p></div></header>

      @if (error()) {
        <div class="card empty"><div class="empty__ic">👤</div><h3>{{ error() }}</h3></div>
      } @else if (t(); as p) {
        <section class="hero" style="padding:1.2rem 1.5rem">
          <div class="row-gap" style="flex-wrap:nowrap;position:relative;z-index:1">
            <span class="av av--lg" style="background:#fff">{{ (p.first_name.charAt(0) + (p.last_name ?? '').charAt(0)).toUpperCase() }}</span>
            <div>
              <h1>{{ p.first_name }} {{ p.last_name }}</h1>
              <p>{{ p.position?.name || p.designation || 'Staff' }} · {{ p.employee_code }}</p>
              <p><span class="st st--{{ p.status.toLowerCase() }}">{{ p.status === 'OnLeave' ? 'On leave' : p.status }}</span></p>
            </div>
          </div>
          @if (teaching()) {
          <div class="hero__stat">
            <div><b>{{ p.weekly_periods }}</b><span>Periods / week</span></div>
            <div><b>{{ p.assignment_count }}</b><span>Assignments</span></div>
            <div><b>{{ p.class_strength ?? '—' }}</b><span>My class students</span></div>
          </div>
          } @else if (p.position; as pp) {
          <div class="hero__stat">
            <div><b>{{ pp.work_days_per_week === 6 ? 'Mon–Sat' : 'Mon–Fri' }}</b><span>Work week</span></div>
            <div><b>{{ pp.shift_start ? pp.shift_start.slice(0, 5) : '—' }}</b><span>Shift starts</span></div>
          </div>
          }
        </section>

        <section class="kpis kpis--sm">
          <a class="kpi kpi--blue" routerLink="/my-staff-attendance">
            <span class="kpi__ic">🗓️</span>
            <div><small>Attendance today</small><b>{{ att()?.today ? statusLabel(att()!.today!.status) : (att()?.today_is_sunday ? 'Holiday' : 'Not marked') }}</b><em>tap to mark or view</em></div>
          </a>
          <a class="kpi kpi--violet" routerLink="/my-teacher-leaves"><span class="kpi__ic">🏖️</span><div><small>My leave</small><b>Apply</b><em>separate from student leave</em></div></a>
          <a class="kpi kpi--teal" routerLink="/my-salary"><span class="kpi__ic">💰</span><div><small>Salary</small><b>Payslips</b><em>view and print</em></div></a>
        </section>

        <section class="grid-2e">
          <article class="card">
            <h3>Details</h3>
            <dl class="dl">
              <dt>Phone</dt><dd>{{ p.phone || '—' }}</dd>
              <dt>Email</dt><dd>{{ p.email || '—' }}</dd>
              <dt>Gender</dt><dd>{{ p.gender || '—' }}</dd>
              <dt>Date of birth</dt><dd>{{ p.date_of_birth ? (p.date_of_birth | date: 'dd MMM yyyy') : '—' }}</dd>
              <dt>Qualification</dt><dd>{{ p.qualification || '—' }}</dd>
              <dt>Specialization</dt><dd>{{ p.specialization || '—' }}</dd>
              <dt>Experience</dt><dd>{{ p.experience_years !== null ? p.experience_years + ' years' : '—' }}</dd>
              <dt>Joined</dt><dd>{{ p.joining_date ? (p.joining_date | date: 'dd MMM yyyy') : '—' }}</dd>
              <dt>Emergency</dt><dd>{{ p.emergency_contact || '—' }}</dd>
              <dt>Address</dt><dd>{{ p.address || '—' }}</dd>
              <dt>Username</dt><dd>{{ p.username }}</dd>
            </dl>
            <p class="hint">To change these details, ask the school admin.</p>
          </article>
          <div>
            @if (p.position; as pp) {
              <article class="card">
                <h3>My position · {{ pp.name }}</h3>
                <p class="muted">{{ pp.work_days_per_week === 6 ? 'Monday to Saturday' : 'Monday to Friday' }}{{ pp.shift_start ? ' · shift ' + pp.shift_start.slice(0, 5) + ' (+' + pp.grace_minutes + ' min grace)' : '' }} · {{ pp.self_attendance ? 'you mark your own attendance' : 'your attendance is marked by the admin' }}</p>
                <div class="leave-bars">
                  @for (k of leaveKinds; track k) {
                    <div>
                      <span>{{ k }} leave</span>
                      <div class="bar"><i [style.width.%]="pct(pp.leave_balance[k])"></i></div>
                      <b>{{ pp.leave_balance[k].used }}{{ pp.leave_balance[k].quota !== null ? ' / ' + pp.leave_balance[k].quota : '' }} <small class="muted">{{ pp.leave_balance[k].quota === null ? 'unlimited' : pp.leave_balance[k].remaining + ' left' }}</small></b>
                    </div>
                  }
                </div>
              </article>
            }
            @if (teaching()) {
            <article class="card">
              <h3>Class teacher of</h3>
              @if (p.class_teacher_class) {
                <p><span class="chip chip--info" style="font-size:.9rem">{{ p.class_teacher_class }}{{ p.class_teacher_section ? '-' + p.class_teacher_section : '' }}</span> · {{ p.class_strength }} students</p>
              } @else { <p class="muted">Not assigned as a class teacher.</p> }
            </article>
            <article class="card">
              <h3>Subjects I teach</h3>
              @for (s of p.subjects; track $index) { <span class="chip chip--ok" style="margin:0 .3rem .3rem 0">{{ s.subject_name }}{{ s.class_name ? ' · ' + s.class_name : '' }}</span> } @empty { <p class="muted">No subjects assigned yet.</p> }
              <p class="hint">Assignments for these subjects appear under <a routerLink="/assignments">Assignments</a>, with every student's submission.</p>
            </article>
            }
          </div>
        </section>

        @if (teaching()) {
        <article class="card">
          <h3>My weekly timetable</h3>
          @if (periods().length) {
            <div class="tablewrap">
              <table class="tbl tt">
                <thead><tr><th>Period</th>@for (d of days; track d) { <th>{{ d }}</th> }</tr></thead>
                <tbody>
                  @for (n of periods(); track n) {
                    <tr>
                      <td><b>P{{ n }}</b></td>
                      @for (d of dayNums; track d) {
                        <td>
                          @for (c of cell(p, d, n); track $index) {
                            <div class="ttc"><b>{{ c.subject_name || 'Period' }}</b><small>Class {{ c.class_name }}{{ c.section_name ? '-' + c.section_name : '' }}{{ c.room ? ' · ' + c.room : '' }}</small>
                              @if (c.start_time) { <small>{{ c.start_time.slice(0, 5) }}{{ c.end_time ? ' – ' + c.end_time.slice(0, 5) : '' }}</small> }</div>
                          } @empty { <span class="muted">—</span> }
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else { <p class="muted">No periods are scheduled for you yet.</p> }
        </article>
        }
      } @else { <div class="skeleton">Loading your profile…</div> }
    </div>
  `,
  styles: `
    .leave-bars { display: grid; gap: .7rem; margin-top: .6rem; }
    .leave-bars > div { display: grid; grid-template-columns: 110px 1fr auto; gap: .6rem; align-items: center; font-size: .84rem; }
    .bar { height: 9px; background: #eef2f6; border-radius: 999px; overflow: hidden; } .bar i { display: block; height: 100%; background: linear-gradient(90deg, #4ade80, #16a34a); border-radius: 999px; }
    .tt td { min-width: 130px; vertical-align: top; }
    .ttc { background: #eff8ff; border-radius: 10px; padding: .4rem .55rem; margin-bottom: .3rem; }
    .ttc b { display: block; font-size: .82rem; color: #175cd3; } .ttc small { display: block; color: #667085; font-size: .72rem; }
  `
})
export class MyProfileComponent {
  private readonly api = inject(StaffService);
  protected readonly t = signal<TeacherDetail | null>(null);
  protected readonly att = signal<MyAttendance | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly days = DAYS.slice(1);
  protected readonly leaveKinds = ['Casual', 'Sick', 'Earned'];
  protected readonly teaching = computed(() => this.t()?.position?.is_teaching ?? true);
  protected pct(b: { quota: number | null; used: number }): number { return b.quota ? Math.min(100, (b.used / b.quota) * 100) : 0; }
  protected readonly dayNums = [1, 2, 3, 4, 5, 6];
  protected readonly periods = computed(() => [...new Set((this.t()?.timetable ?? []).map((x) => x.period_no))].sort((a, b) => a - b));

  constructor() {
    this.api.me().subscribe({ next: (d) => this.t.set(d), error: () => this.error.set('Your teacher profile could not be loaded. Please ask the admin to link your login to a teacher profile.') });
    this.api.myAttendance().subscribe({ next: (a) => this.att.set(a), error: () => undefined });
  }

  protected cell(p: TeacherDetail, day: number, period: number): TeacherDetail['timetable'] {
    return p.timetable.filter((x) => x.day_of_week === day && x.period_no === period);
  }

  protected statusLabel(s: string): string { return s === 'HalfDay' ? 'Half day' : s; }
}
