import { Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { StaffService } from '../data/staff.service';
import { NotificationService } from '../../../core/services/notification.service';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { MoneyPipe } from '../../../shared/ui/money.pipe';
import { Position, PositionList, PositionRole } from '../../../core/models/staff.models';

interface Form {
  id: number | null; name: string; category: string; teaching: boolean; role: string; description: string;
  dpw: number; shift: string; grace: number | null; self: boolean;
  cl: number | null; sl: number | null; el: number | null; clUnl: boolean; slUnl: boolean; elUnl: boolean;
  basic: number | null; hra: number | null; transport: number | null; other: number | null; pf: number | null; tax: number | null; otherDed: number | null; active: boolean;
}

const ROLE_LABELS: Record<string, { label: string; hint: string }> = {
  Staff: { label: 'General staff', hint: 'Own attendance, leave and salary only' },
  Accountant: { label: 'Accountant', hint: 'Fees and finance' },
  HRPayrollManager: { label: 'HR manager', hint: 'Staff attendance, leave and payroll' },
  Receptionist: { label: 'Front desk', hint: 'Students, admissions and fee collection' },
  Librarian: { label: 'Librarian', hint: 'Own portal (library module is coming)' },
  TransportManager: { label: 'Transport manager', hint: 'Own portal (transport module is coming)' },
  AdmissionOfficer: { label: 'Admission officer', hint: 'Enquiries, admissions and students' },
  Principal: { label: 'Principal / vice principal', hint: 'Full school access' }
};

const MODULES: Record<string, string> = {
  student: 'Students', fee: 'Fees', admission: 'Admissions', attendance: 'Attendance', exam: 'Exams', academic: 'Academics', teacher: 'Staff',
  payroll: 'Payroll', communication: 'Communication', settings: 'Settings', assignment: 'Assignments', timetable: 'Timetable', leave: 'Student leave'
};

interface Tpl { name: string; icon: string; category: string; role: string; dpw: number; shift: string; self: boolean; cl: number; sl: number; el: number | null; description: string; }
const TEMPLATES: Tpl[] = [
  { name: 'Accountant', icon: '🧮', category: 'Administrative', role: 'Accountant', dpw: 6, shift: '09:00', self: true, cl: 12, sl: 10, el: null, description: 'Fee collection, receipts and accounts' },
  { name: 'HR Manager', icon: '🧑‍💼', category: 'Administrative', role: 'HRPayrollManager', dpw: 6, shift: '09:00', self: true, cl: 12, sl: 10, el: null, description: 'Staff attendance, leave and payroll' },
  { name: 'Receptionist', icon: '🛎️', category: 'Administrative', role: 'Receptionist', dpw: 6, shift: '08:30', self: true, cl: 10, sl: 8, el: null, description: 'Front desk, enquiries, fee desk' },
  { name: 'Admission Officer', icon: '📝', category: 'Administrative', role: 'AdmissionOfficer', dpw: 6, shift: '09:00', self: true, cl: 10, sl: 8, el: null, description: 'Enquiries and admissions' },
  { name: 'Librarian', icon: '📚', category: 'Administrative', role: 'Librarian', dpw: 6, shift: '08:30', self: true, cl: 10, sl: 8, el: null, description: 'Library' },
  { name: 'Vice Principal', icon: '🎓', category: 'Administrative', role: 'Principal', dpw: 6, shift: '08:30', self: true, cl: 15, sl: 12, el: 10, description: 'School management' },
  { name: 'Transport Manager', icon: '🚌', category: 'Support', role: 'TransportManager', dpw: 6, shift: '07:00', self: true, cl: 8, sl: 8, el: null, description: 'Buses and routes' },
  { name: 'Security Guard', icon: '🛡️', category: 'Support', role: 'Staff', dpw: 6, shift: '07:00', self: false, cl: 8, sl: 6, el: null, description: 'Gate and campus security. Attendance is marked by the admin.' },
  { name: 'Peon / Attendant', icon: '🧹', category: 'Support', role: 'Staff', dpw: 6, shift: '07:30', self: false, cl: 8, sl: 6, el: null, description: 'Office and campus support' },
  { name: 'Driver', icon: '🚐', category: 'Support', role: 'Staff', dpw: 6, shift: '06:30', self: false, cl: 8, sl: 6, el: null, description: 'School bus / van driver' },
  { name: 'Lab Assistant', icon: '🔬', category: 'Support', role: 'Staff', dpw: 6, shift: '08:00', self: true, cl: 10, sl: 8, el: null, description: 'Science and computer labs' },
  { name: 'Counselor', icon: '💬', category: 'Administrative', role: 'Staff', dpw: 5, shift: '09:00', self: true, cl: 12, sl: 10, el: null, description: 'Student counselling' }
];

/** Admin: define the school's own posts, their access, work week, paid leave and default salary. */
@Component({
  selector: 'app-positions-admin',
  imports: [FormsModule, ModalComponent, MoneyPipe],
  template: `
    <div class="alert" style="margin-bottom:1rem">
      💡 Every school has its own posts. Create only the ones you need (for example just <b>Teacher</b> and <b>Guard</b>). The post decides what the person sees after login,
      their weekly off, late rule, paid leave days and default salary.
    </div>

    <div class="row-gap" style="justify-content:space-between;margin-bottom:1rem">
      <div class="chips"><span class="chip chip--info">{{ data()?.items?.length ?? 0 }} positions</span></div>
      <button type="button" class="btn btn--primary" (click)="openNew()">＋ Add position</button>
    </div>

    @if (data(); as d) {
      <div class="pgrid">
        @for (p of d.items; track p.position_id) {
          <article class="pcard" [class.pcard--off]="!p.is_active">
            <header>
              <span class="pcard__ic" [attr.data-c]="p.category">{{ icon(p) }}</span>
              <div class="pcard__t"><h3>{{ p.name }}</h3>
                <span class="chip" [class.chip--ok]="p.category === 'Teaching'" [class.chip--info]="p.category === 'Administrative'">{{ p.category }}</span>
                @if (!p.is_active) { <span class="chip chip--due">Inactive</span> }</div>
              <span class="pcard__n"><b>{{ p.staff_count }}</b><small>staff</small></span>
            </header>
            @if (p.description) { <p class="muted">{{ p.description }}</p> }
            <div class="pcard__row"><span>Access</span><div class="mods">@for (m of modulesOf(p.role_name, p.is_teaching); track m) { <i>{{ m }}</i> }</div></div>
            <div class="pcard__row"><span>Work week</span><b>{{ p.work_days_per_week === 6 ? 'Mon – Sat' : 'Mon – Fri' }}{{ p.shift_start ? ' · from ' + p.shift_start.slice(0, 5) : '' }}</b></div>
            <div class="pcard__row"><span>Attendance</span><b>{{ p.self_attendance ? 'Self-marked' : 'Marked by admin' }}</b></div>
            <div class="pcard__row"><span>Paid leave / year</span>
              <b>Casual {{ q(p.casual_leave) }} · Sick {{ q(p.sick_leave) }} · Earned {{ q(p.earned_leave) }}</b></div>
            <div class="pcard__row"><span>Default salary</span><b>{{ p.net !== null ? (p.net | money: d.currency_code) + ' / month' : 'Not set' }}</b></div>
            <footer>
              <button type="button" class="btn btn--sm" (click)="openEdit(p)">✏️ Edit</button>
              @if (p.basic) { <button type="button" class="btn btn--sm" [disabled]="p.staff_count === 0" (click)="openApply(p)">💰 Apply salary</button> }
              <span class="grow"></span>
              <button type="button" class="ic" aria-label="Delete position" (click)="remove(p)">🗑️</button>
            </footer>
          </article>
        } @empty { <div class="card empty" style="grid-column:1/-1"><div class="empty__ic">🏷️</div><h3>No positions yet</h3><p>Add the first post of your school.</p></div> }
      </div>
    } @else { <div class="skeleton">Loading…</div> }

    <!-- add / edit -->
    @if (form(); as f) {
      <app-modal [title]="f.id ? 'Edit position' : 'Add position'" subtitle="Defines access, work policy, paid leave and salary for this post" size="lg" (closed)="form.set(null)">
        <form class="form" (ngSubmit)="save()" id="pform" novalidate>
          @if (!f.id) {
            <div>
              <div class="sect">Start from a template (optional)</div>
              <div class="tpls">@for (t of templates; track t.name) { <button type="button" class="tpl" (click)="apply(f, t)"><span>{{ t.icon }}</span>{{ t.name }}</button> }</div>
            </div>
          }

          <div class="sect">Basics</div>
          <div class="two">
            <label>Position name <span class="req">*</span><input type="text" name="n" maxlength="100" [(ngModel)]="f.name" placeholder="e.g. Accountant" [class.bad]="touched() && errs(f)['name']" />
              @if (touched() && errs(f)['name']) { <small class="err">{{ errs(f)['name'] }}</small> }</label>
            <label>Category
              <select name="c" [(ngModel)]="f.category" [disabled]="f.teaching"><option>Teaching</option><option>Administrative</option><option>Support</option></select></label>
          </div>
          <label class="check"><input type="checkbox" name="t" [(ngModel)]="f.teaching" (ngModelChange)="onTeaching(f)" [disabled]="!!f.id && locked()" />
            This post teaches classes (subjects, class teacher, timetable and assignments)</label>
          @if (f.id && locked() && true) { <small class="muted">Teaching type is locked because staff already hold this position.</small> }
          @if (!f.teaching) {
            <label>Access after login
              <select name="r" [(ngModel)]="f.role">@for (r of roles(); track r.role) { <option [value]="r.role">{{ rl(r.role).label }} · {{ rl(r.role).hint }}</option> }</select></label>
            <div class="mods mods--lg">@for (m of modulesOf(f.role, false); track m) { <i>{{ m }}</i> }</div>
          } @else { <p class="due-note">Teaching posts get the teacher access: attendance, marks, assignments, timetable and own portal.</p> }
          <label>Description<input type="text" name="d" maxlength="300" [(ngModel)]="f.description" placeholder="What does this post do?" /></label>

          <div class="sect">Work policy</div>
          <div class="three">
            <label>Work week<select name="dpw" [(ngModel)]="f.dpw"><option [ngValue]="6">Monday to Saturday</option><option [ngValue]="5">Monday to Friday</option></select></label>
            <label>Shift starts at<input type="time" name="sh" [(ngModel)]="f.shift" /></label>
            <label>Grace (minutes)<input type="number" name="g" min="0" max="180" [(ngModel)]="f.grace" [class.bad]="touched() && errs(f)['grace']" />
              @if (touched() && errs(f)['grace']) { <small class="err">{{ errs(f)['grace'] }}</small> }</label>
          </div>
          <small class="muted">If someone marks Present after shift start + grace, it is saved as Late automatically. Leave the shift empty for no late rule.</small>
          <label class="check"><input type="checkbox" name="s" [(ngModel)]="f.self" /> Staff can mark their own attendance (turn off for guards/drivers; the admin marks them)</label>

          <div class="sect">Paid leave per year</div>
          <div class="three">
            <label>Casual leave<input type="number" name="cl" min="0" max="365" [(ngModel)]="f.cl" [disabled]="f.clUnl" [class.bad]="touched() && errs(f)['cl']" />
              <span class="check"><input type="checkbox" name="clu" [(ngModel)]="f.clUnl" /> Unlimited</span></label>
            <label>Sick leave<input type="number" name="sl" min="0" max="365" [(ngModel)]="f.sl" [disabled]="f.slUnl" [class.bad]="touched() && errs(f)['sl']" />
              <span class="check"><input type="checkbox" name="slu" [(ngModel)]="f.slUnl" /> Unlimited</span></label>
            <label>Earned leave<input type="number" name="el" min="0" max="365" [(ngModel)]="f.el" [disabled]="f.elUnl" [class.bad]="touched() && errs(f)['el']" />
              <span class="check"><input type="checkbox" name="elu" [(ngModel)]="f.elUnl" /> Unlimited</span></label>
          </div>
          @if (touched() && (errs(f)['cl'] || errs(f)['sl'] || errs(f)['el'])) { <small class="err">Leave days must be between 0 and 365.</small> }
          <small class="muted">Staff cannot apply for more paid days than this in a year. Unpaid leave is always allowed and is cut from salary.</small>

          <div class="sect">Default salary (optional)</div>
          <div class="three">
            <label>Basic<input type="number" name="b" min="0" step="0.01" [(ngModel)]="f.basic" [class.bad]="touched() && errs(f)['basic']" />
              @if (touched() && errs(f)['basic']) { <small class="err">{{ errs(f)['basic'] }}</small> }</label>
            <label>House rent<input type="number" name="h" min="0" step="0.01" [(ngModel)]="f.hra" [disabled]="!f.basic" /></label>
            <label>Transport<input type="number" name="tr" min="0" step="0.01" [(ngModel)]="f.transport" [disabled]="!f.basic" /></label>
            <label>Other allowance<input type="number" name="o" min="0" step="0.01" [(ngModel)]="f.other" [disabled]="!f.basic" /></label>
            <label>Provident fund<input type="number" name="pf" min="0" step="0.01" [(ngModel)]="f.pf" [disabled]="!f.basic" /></label>
            <label>Tax<input type="number" name="tx" min="0" step="0.01" [(ngModel)]="f.tax" [disabled]="!f.basic" /></label>
          </div>
          @if (touched() && errs(f)['ded']) { <small class="err">{{ errs(f)['ded'] }}</small> }
          @if (f.basic) { <p class="due-note">Gross <b>{{ gross(f) }}</b> · Deductions <b>{{ ded(f) }}</b> · Net per month <b>{{ gross(f) - ded(f) }}</b></p> }
          <label class="check"><input type="checkbox" name="a" [(ngModel)]="f.active" /> Position is active (new staff can be added to it)</label>
        </form>
        <div footer>
          <button type="button" class="btn" (click)="form.set(null)">Cancel</button>
          <button type="submit" form="pform" class="btn btn--primary" [disabled]="busy()">{{ busy() ? 'Saving…' : (f.id ? 'Save changes' : 'Create position') }}</button>
        </div>
      </app-modal>
    }

    <!-- apply salary -->
    @if (apply$(); as a) {
      <app-modal title="Apply position salary" [subtitle]="a.p.name" size="sm" (closed)="apply$.set(null)">
        <form class="form" (ngSubmit)="doApply()" id="aform" novalidate>
          <p class="due-note">{{ a.p.staff_count }} active staff will get <b>{{ a.p.net | money: currencyCode() }}</b> net per month (basic {{ a.p.basic | money: currencyCode() }}).</p>
          <label>Effective from <span class="req">*</span><input type="date" name="d" [(ngModel)]="a.date" /></label>
          <p class="hint">Adds a new salary row for each person, so history is kept. Anyone with a custom salary on the same date is replaced. Slips already paid never change.</p>
        </form>
        <div footer><button type="button" class="btn" (click)="apply$.set(null)">Cancel</button><button type="submit" form="aform" class="btn btn--primary" [disabled]="busy()">Apply to {{ a.p.staff_count }} staff</button></div>
      </app-modal>
    }
  `,
  styles: `
    .chips { display: flex; gap: .4rem; flex-wrap: wrap; }
    .pgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 1rem; }
    .pcard { background: #fff; border: 1px solid #e5e9ef; border-radius: 18px; padding: 1rem 1.1rem; box-shadow: 0 1px 2px rgba(16,24,40,.06), 0 6px 20px rgba(16,24,40,.05); display: flex; flex-direction: column; gap: .5rem; transition: transform .1s, box-shadow .12s; }
    .pcard:hover { transform: translateY(-2px); box-shadow: 0 12px 28px rgba(16,24,40,.1); }
    .pcard--off { opacity: .65; }
    .pcard header { display: flex; align-items: center; gap: .8rem; }
    .pcard__ic { width: 46px; height: 46px; border-radius: 14px; display: grid; place-items: center; font-size: 1.4rem; background: #f2f4f7; flex: none; }
    .pcard__ic[data-c='Teaching'] { background: #dcfce7; } .pcard__ic[data-c='Administrative'] { background: #dbeafe; } .pcard__ic[data-c='Support'] { background: #fef3c7; }
    .pcard__t { flex: 1; min-width: 0; } .pcard__t h3 { margin: 0 0 .2rem; font-size: 1.02rem; } .pcard__t .chip { margin-right: .25rem; }
    .pcard__n { text-align: center; } .pcard__n b { display: block; font-size: 1.4rem; line-height: 1; } .pcard__n small { color: #667085; }
    .pcard p { margin: 0; font-size: .82rem; }
    .pcard__row { display: flex; justify-content: space-between; gap: .8rem; font-size: .8rem; border-top: 1px dashed #eef1f5; padding-top: .45rem; align-items: center; }
    .pcard__row > span { color: #667085; flex: none; } .pcard__row > b { text-align: right; }
    .pcard footer { display: flex; gap: .4rem; margin-top: .3rem; align-items: center; }
    .mods { display: flex; gap: .25rem; flex-wrap: wrap; justify-content: flex-end; } .mods--lg { justify-content: flex-start; }
    .mods i { font-style: normal; font-size: .68rem; font-weight: 700; background: #eff8ff; color: #175cd3; border-radius: 999px; padding: .1rem .5rem; }
    .tpls { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .5rem; }
    .tpl { display: inline-flex; gap: .35rem; align-items: center; border: 1px solid #d0d5dd; background: #fff; border-radius: 999px; padding: .3rem .8rem; font: inherit; font-size: .8rem; font-weight: 700; color: #344054; cursor: pointer; }
    .tpl:hover { border-color: #16a34a; color: #14532d; background: #f0fdf4; }
  `
})
export class PositionsAdminComponent {
  private readonly api = inject(StaffService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  readonly changed = output<void>();

  protected readonly templates = TEMPLATES;
  protected readonly data = signal<PositionList | null>(null);
  protected readonly roles = signal<PositionRole[]>([]);
  protected readonly form = signal<Form | null>(null);
  protected readonly apply$ = signal<{ p: Position; date: string } | null>(null);
  protected readonly busy = signal(false);
  protected readonly touched = signal(false);
  protected readonly currencyCode = computed(() => this.data()?.currency_code ?? 'INR');
  private editing: Position | null = null;

  constructor() {
    this.load();
    this.api.positionRoles().subscribe((r) => this.roles.set(r?.items ?? []));
  }

  private load(): void { this.api.positions().subscribe((d) => this.data.set(d)); }

  protected rl(role: string): { label: string; hint: string } { return ROLE_LABELS[role] ?? { label: role, hint: '' }; }
  protected q(v: number | null): string { return v === null ? '∞' : String(v); }
  protected icon(p: Position): string { return TEMPLATES.find((t) => t.name.toLowerCase() === p.name.toLowerCase())?.icon ?? (p.is_teaching ? '👩‍🏫' : p.category === 'Administrative' ? '🗂️' : '🛡️'); }

  protected modulesOf(role: string, teaching: boolean): string[] {
    if (teaching) return ['Own portal', 'Students', 'Attendance', 'Assignments', 'Exams', 'Timetable'];
    const perms = this.roles().find((r) => r.role === role)?.permissions ?? [];
    const set = new Set<string>(['Own portal']);
    for (const c of perms) { const m = MODULES[c.split('.')[0]]; if (m && c !== 'teacher.self') set.add(m); }
    return [...set];
  }

  protected locked(): boolean { return (this.editing?.total_count ?? 0) > 0; }

  private blank(): Form {
    return { id: null, name: '', category: 'Support', teaching: false, role: 'Staff', description: '', dpw: 6, shift: '', grace: 15, self: true,
      cl: 12, sl: 10, el: null, clUnl: false, slUnl: false, elUnl: true, basic: null, hra: null, transport: null, other: null, pf: null, tax: null, otherDed: null, active: true };
  }

  protected openNew(): void { this.editing = null; this.touched.set(false); this.form.set(this.blank()); }

  protected openEdit(p: Position): void {
    this.editing = p; this.touched.set(false);
    this.form.set({ id: p.position_id, name: p.name, category: p.category, teaching: p.is_teaching, role: p.role_name, description: p.description ?? '', dpw: p.work_days_per_week,
      shift: p.shift_start ? p.shift_start.slice(0, 5) : '', grace: p.grace_minutes, self: p.self_attendance,
      cl: p.casual_leave, sl: p.sick_leave, el: p.earned_leave, clUnl: p.casual_leave === null, slUnl: p.sick_leave === null, elUnl: p.earned_leave === null,
      basic: p.basic, hra: p.hra, transport: p.transport, other: p.other_allowance, pf: p.pf, tax: p.tax, otherDed: p.other_deduction, active: p.is_active });
  }

  protected apply(f: Form, t: Tpl): void {
    f.name = t.name; f.category = t.category; f.teaching = false; f.role = t.role; f.dpw = t.dpw; f.shift = t.shift; f.self = t.self;
    f.cl = t.cl; f.sl = t.sl; f.el = t.el; f.clUnl = false; f.slUnl = false; f.elUnl = t.el === null; f.description = t.description;
  }

  protected onTeaching(f: Form): void { if (f.teaching) { f.category = 'Teaching'; f.role = 'Teacher'; } else { f.category = 'Support'; f.role = 'Staff'; } }

  protected n(v: number | null): number { return Number(v ?? 0); }
  protected gross(f: Form): number { return this.n(f.basic) + this.n(f.hra) + this.n(f.transport) + this.n(f.other); }
  protected ded(f: Form): number { return this.n(f.pf) + this.n(f.tax) + this.n(f.otherDed); }

  protected errs(f: Form): Record<string, string> {
    const e: Record<string, string> = {};
    const name = f.name.trim();
    if (!name) e['name'] = 'Enter the position name.';
    else if (name.length > 100) e['name'] = 'Max 100 characters.';
    else if ((this.data()?.items ?? []).some((p) => p.position_id !== f.id && p.name.toLowerCase() === name.toLowerCase())) e['name'] = 'A position with this name already exists.';
    if (f.grace === null || Number(f.grace) < 0 || Number(f.grace) > 180) e['grace'] = 'Enter 0 to 180 minutes.';
    for (const [k, v, u] of [['cl', f.cl, f.clUnl], ['sl', f.sl, f.slUnl], ['el', f.el, f.elUnl]] as [string, number | null, boolean][]) {
      if (!u && (v === null || (v as unknown) === '' || Number(v) < 0 || Number(v) > 365)) e[k] = 'invalid';
    }
    if (f.basic !== null && (f.basic as unknown) !== '') {
      if (Number(f.basic) <= 0) e['basic'] = 'Basic must be more than 0 (or leave it empty).';
      else if (this.ded(f) > this.gross(f)) e['ded'] = 'Deductions cannot be more than the gross salary.';
    }
    return e;
  }

  protected save(): void {
    const f = this.form();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.errs(f)).length) { this.notify.error('Please fix the highlighted fields.'); return; }
    const hasSalary = !!f.basic && Number(f.basic) > 0;
    this.busy.set(true);
    this.api.savePosition({
      PositionId: f.id, Name: f.name.trim(), Category: f.teaching ? 'Teaching' : f.category, IsTeaching: f.teaching, RoleName: f.teaching ? 'Teacher' : f.role,
      Description: f.description.trim() || null, WorkDaysPerWeek: f.dpw, ShiftStart: f.shift || null, GraceMinutes: Number(f.grace ?? 0), SelfAttendance: f.self,
      CasualLeave: f.clUnl ? null : Number(f.cl), SickLeave: f.slUnl ? null : Number(f.sl), EarnedLeave: f.elUnl ? null : Number(f.el),
      Basic: hasSalary ? Number(f.basic) : null, Hra: hasSalary ? this.n(f.hra) : 0, Transport: hasSalary ? this.n(f.transport) : 0, OtherAllowance: hasSalary ? this.n(f.other) : 0,
      Pf: hasSalary ? this.n(f.pf) : 0, Tax: hasSalary ? this.n(f.tax) : 0, OtherDeduction: hasSalary ? this.n(f.otherDed) : 0, IsActive: f.active
    }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Position saved.'); this.form.set(null); this.load(); this.changed.emit(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected async remove(p: Position): Promise<void> {
    if (p.total_count > 0) {
      this.notify.info(`${p.total_count} staff belong to “${p.name}”. Move them to another position first, or edit the position and turn off “active”.`);
      return;
    }
    const c = await this.confirm.ask({ title: `Delete “${p.name}”?`, message: 'No staff hold this position, so it can be removed safely.', confirmText: 'Delete', danger: true });
    if (!c.ok) return;
    this.api.deletePosition(p.position_id).subscribe((r) => { if (r.isSuccess) { this.notify.success('Position deleted.'); this.load(); this.changed.emit(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); });
  }

  protected openApply(p: Position): void { this.apply$.set({ p, date: new Date().toLocaleDateString('en-CA') }); }

  protected doApply(): void {
    const a = this.apply$();
    if (!a || !a.date) return;
    this.busy.set(true);
    this.api.applyPositionSalary(a.p.position_id, a.date).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success(`Salary applied to ${r.data?.updated ?? 0} staff. They are notified.`); this.apply$.set(null); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }
}
