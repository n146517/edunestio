import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { OnboardingService } from './data/onboarding.service';
import { StaffService } from '../staff/data/staff.service';
import { AcademicService } from '../academic/data/academic.service';
import { AccessService } from '../access/data/access.service';
import { AuthStore } from '../../core/auth/auth.store';
import { NotificationService } from '../../core/services/notification.service';
import { Position } from '../../core/models/staff.models';
import { SchoolClass, Section, Subject } from '../../core/models/api.models';
import { AccessRole } from '../../core/models/access.models';
import { ChecklistStatus, OnboardRequest, OnboardResult, OnboardingDetail, OnboardingRow, OnboardingState } from '../../core/models/onboarding.models';

/** Standard joining documents. Mirrors academics.onboarding_default_items in the database. */
const DOCS: { key: string; label: string; required: (teaching: boolean) => boolean }[] = [
  { key: 'id_proof', label: 'Photo ID proof (Aadhaar / PAN / Passport)', required: () => true },
  { key: 'address_proof', label: 'Address proof', required: () => true },
  { key: 'photo', label: 'Passport-size photo', required: () => true },
  { key: 'qualification', label: 'Qualification certificates', required: (t) => t },
  { key: 'experience', label: 'Experience / relieving letter', required: () => false },
  { key: 'bank', label: 'Bank account details (for salary)', required: () => true },
  { key: 'appointment', label: 'Signed appointment letter', required: () => true },
  { key: 'police', label: 'Police verification', required: () => false }
];
const STEPS = ['Personal', 'Job', 'Salary', 'Login & access', 'Documents', 'Review'];
type SalaryMode = 'default' | 'custom' | 'later';

interface SubjectPick { id: number; name: string; checked: boolean; classId: number | null; }
interface Wizard {
  firstName: string; lastName: string; gender: string; dob: string; phone: string; email: string; address: string; emergency: string;
  positionId: number | null; designation: string; joining: string; qualification: string; specialization: string; experience: number | null;
  ctClassId: number | null; ctSectionId: number | null; subjects: SubjectPick[];
  salaryMode: SalaryMode; basic: number | null; hra: number; transport: number; other: number; pf: number; tax: number; otherDed: number;
  createLogin: boolean; username: string; usernameTouched: boolean; ownPassword: boolean; password: string; extraRoleIds: number[];
  docs: Record<string, ChecklistStatus>;
}

/**
 * Staff onboarding for the school admin. A six-step hire (personal, job, salary, login and access, documents, review),
 * then a checklist per person that stays open until every required joining document is in.
 */
@Component({
  selector: 'app-onboarding',
  imports: [DatePipe, FormsModule],
  template: `
    <section class="ux">
      <div class="fx-head">
        <div><h1>Staff Onboarding</h1><p>Hire a new staff member, create their login and track joining documents.</p></div>
        <button type="button" class="btn btn--primary" (click)="start()">+ Onboard new staff</button>
      </div>

      <div class="tabs">
        <button type="button" [class.on]="filter() === 'InProgress'" (click)="setFilter('InProgress')">In progress</button>
        <button type="button" [class.on]="filter() === 'Complete'" (click)="setFilter('Complete')">Completed</button>
      </div>

      <div class="card">
        <input type="search" class="search" placeholder="Search name or employee code" [ngModel]="search()" (ngModelChange)="onSearch($event)" />
        @if (!loaded()) { <div class="skeleton">Loading…</div> }
        @else if (rows().length === 0) {
          <div class="empty"><div class="empty__ic">🧑‍💼</div>
            <h3>{{ filter() === 'InProgress' ? 'Nobody is being onboarded right now' : 'No completed onboardings yet' }}</h3>
            <p>Use “Onboard new staff” when someone joins.</p></div>
        } @else {
          <div class="tablewrap"><table class="tbl">
            <thead><tr><th>Staff</th><th>Post</th><th>Joined</th><th>Documents</th><th>Login</th><th></th></tr></thead>
            <tbody>
              @for (r of rows(); track r.teacher_id) {
                <tr>
                  <td><b>{{ r.name }}</b><div class="muted small">{{ r.employee_code }}</div></td>
                  <td>{{ r.position || '-' }}</td>
                  <td>{{ r.joining_date ? (r.joining_date | date: 'dd MMM yyyy') : '-' }}</td>
                  <td>
                    <div class="bar"><span [style.width.%]="r.total_items ? (100 * r.done_items / r.total_items) : 0"></span></div>
                    <div class="muted small">{{ r.done_items }}/{{ r.total_items }} done @if (r.pending_required > 0) { · <b class="warn">{{ r.pending_required }} required pending</b> }</div>
                  </td>
                  <td>
                    @if (!r.has_login) { <span class="chip">No login</span> }
                    @else if (r.must_change_password) { <span class="chip chip--warn">Not signed in yet</span> }
                    @else { <span class="chip chip--ok">Active</span> }
                  </td>
                  <td class="acts"><button type="button" class="btn btn--sm" (click)="openDetail(r.teacher_id)">Checklist</button></td>
                </tr>
              }
            </tbody>
          </table></div>
        }
      </div>
    </section>

    @if (wiz(); as w) {
      <div class="modal-backdrop">
        <div class="modal modal--wide">
          @if (result(); as res) {
            <h3>✅ {{ res.name }} is onboarded</h3>
            <p class="muted">Employee code <b>{{ res.employee_code }}</b> · {{ res.position }}</p>
            @if (res.username) {
              <div class="cred">
                <div><span class="muted">Username</span><b>{{ res.username }}</b></div>
                @if (res.temporary_password) {
                  <div><span class="muted">Temporary password</span><b class="mono">{{ res.temporary_password }}</b></div>
                  <p class="hint">Shown only now. The person must choose their own password at the first sign-in.</p>
                } @else {
                  <p class="hint">The password you typed is temporary. The person must choose their own at the first sign-in.</p>
                }
              </div>
              <div class="acts">
                <button type="button" class="btn" (click)="copyCredentials(res)">Copy</button>
                <button type="button" class="btn" (click)="printSheet(res)">Print sheet</button>
                @if (waLink(res); as href) { <a class="btn btn--wa" [href]="href" target="_blank" rel="noopener">Send on WhatsApp</a> }
              </div>
            } @else { <p class="muted">No login was created. You can add one later from Users &amp; Access.</p> }
            <p class="hint">Next: collect the pending joining documents from the checklist.</p>
            <div class="modal__actions">
              <button type="button" class="btn" (click)="closeWizard()">Close</button>
              <button type="button" class="btn btn--primary" (click)="openAfterHire(res.teacher_id)">Open checklist</button>
            </div>
          } @else {
            <h3>Onboard new staff</h3>
            <ol class="steps">
              @for (s of steps; track s; let i = $index) { <li [class.on]="step() === i" [class.done]="step() > i">{{ i + 1 }}. {{ s }}</li> }
            </ol>

            @switch (step()) {
              @case (0) {
                <div class="grid2">
                  <label>First name *<input type="text" name="fn" [(ngModel)]="w.firstName" maxlength="100" (ngModelChange)="suggest(w)" />@if (err('firstName')) { <small class="bad">{{ err('firstName') }}</small> }</label>
                  <label>Last name<input type="text" name="ln" [(ngModel)]="w.lastName" maxlength="100" (ngModelChange)="suggest(w)" />@if (err('lastName')) { <small class="bad">{{ err('lastName') }}</small> }</label>
                  <label>Gender<select name="g" [(ngModel)]="w.gender"><option value="">-</option><option>Male</option><option>Female</option><option>Other</option></select></label>
                  <label>Date of birth<input type="date" name="dob" [(ngModel)]="w.dob" />@if (err('dob')) { <small class="bad">{{ err('dob') }}</small> }</label>
                  <label>Phone *<input type="tel" name="ph" [(ngModel)]="w.phone" maxlength="20" />@if (err('phone')) { <small class="bad">{{ err('phone') }}</small> }</label>
                  <label>Email<input type="email" name="em" [(ngModel)]="w.email" maxlength="256" />@if (err('email')) { <small class="bad">{{ err('email') }}</small> }</label>
                  <label class="span2">Address<input type="text" name="ad" [(ngModel)]="w.address" maxlength="500" /></label>
                  <label>Emergency contact (phone)<input type="tel" name="ec" [(ngModel)]="w.emergency" maxlength="100" />@if (err('emergency')) { <small class="bad">{{ err('emergency') }}</small> }</label>
                </div>
              }
              @case (1) {
                <div class="grid2">
                  <label>Post *<select name="pos" [ngModel]="w.positionId" (ngModelChange)="onPosition(w, $event)">
                    <option [ngValue]="null">Choose…</option>
                    @for (p of positions(); track p.position_id) { <option [ngValue]="p.position_id">{{ p.name }}</option> }
                  </select>@if (err('position')) { <small class="bad">{{ err('position') }}</small> }
                    @if (pos(w); as p) { <small class="muted">Access: {{ p.role_name }} · {{ p.work_days_per_week }}-day week</small> }</label>
                  <label>Designation<input type="text" name="des" [(ngModel)]="w.designation" maxlength="100" /></label>
                  <label>Joining date<input type="date" name="jd" [(ngModel)]="w.joining" /></label>
                  <label>Qualification<input type="text" name="q" [(ngModel)]="w.qualification" maxlength="200" /></label>
                  <label>Specialization<input type="text" name="sp" [(ngModel)]="w.specialization" maxlength="200" /></label>
                  <label>Experience (years)<input type="number" name="ex" [(ngModel)]="w.experience" min="0" max="60" step="0.5" />@if (err('experience')) { <small class="bad">{{ err('experience') }}</small> }</label>
                </div>
                @if (teaching(w)) {
                  <fieldset>
                    <legend>Class teacher (optional)</legend>
                    <div class="grid2">
                      <label>Class<select name="ctc" [ngModel]="w.ctClassId" (ngModelChange)="onCtClass(w, $event)"><option [ngValue]="null">None</option>
                        @for (c of classes(); track c.class_id) { <option [ngValue]="c.class_id">{{ c.name }}</option> }</select></label>
                      <label>Section<select name="cts" [(ngModel)]="w.ctSectionId" [disabled]="!w.ctClassId"><option [ngValue]="null">All sections</option>
                        @for (s of sections(); track s.section_id) { <option [ngValue]="s.section_id">{{ s.name }}</option> }</select></label>
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend>Subjects taught</legend>
                    <div class="checks">
                      @for (s of w.subjects; track s.id) { <label class="check"><input type="checkbox" [name]="'sub' + s.id" [(ngModel)]="s.checked" /> {{ s.name }}</label> }
                      @if (w.subjects.length === 0) { <span class="muted small">No subjects set up yet.</span> }
                    </div>
                  </fieldset>
                }
              }
              @case (2) {
                <div class="modes">
                  @if (pos(w)?.basic) {
                    <label class="check"><input type="radio" name="sm" value="default" [(ngModel)]="w.salaryMode" />
                      <span>Use the post's salary: gross <b>{{ pos(w)!.gross }}</b>, net <b>{{ pos(w)!.net }}</b></span></label>
                  }
                  <label class="check"><input type="radio" name="sm" value="custom" [(ngModel)]="w.salaryMode" /><span>Enter a salary for this person</span></label>
                  <label class="check"><input type="radio" name="sm" value="later" [(ngModel)]="w.salaryMode" /><span>Set the salary later (Staff HR)</span></label>
                </div>
                @if (w.salaryMode === 'custom') {
                  <div class="grid3">
                    <label>Basic *<input type="number" name="b" [(ngModel)]="w.basic" min="0" />@if (err('basic')) { <small class="bad">{{ err('basic') }}</small> }</label>
                    <label>HRA<input type="number" name="h" [(ngModel)]="w.hra" min="0" /></label>
                    <label>Transport<input type="number" name="t" [(ngModel)]="w.transport" min="0" /></label>
                    <label>Other allowance<input type="number" name="o" [(ngModel)]="w.other" min="0" /></label>
                    <label>PF (deduction)<input type="number" name="pf" [(ngModel)]="w.pf" min="0" /></label>
                    <label>Tax (deduction)<input type="number" name="tx" [(ngModel)]="w.tax" min="0" /></label>
                    <label>Other deduction<input type="number" name="od" [(ngModel)]="w.otherDed" min="0" /></label>
                  </div>
                  <p class="hint">Gross {{ gross(w) }} · Net {{ gross(w) - deductions(w) }}. Effective from the joining date.</p>
                }
              }
              @case (3) {
                <label class="check"><input type="checkbox" name="cl" [(ngModel)]="w.createLogin" /> <span><b>Create a login</b> so this person can sign in</span></label>
                @if (w.createLogin) {
                  <div class="grid2">
                    <label>Username *<input type="text" name="un" [(ngModel)]="w.username" (ngModelChange)="onUsername(w)" maxlength="60" autocomplete="off" />
                      @if (unameState() === 'checking') { <small class="muted">Checking…</small> }
                      @else if (unameState() === 'ok') { <small class="ok">Available</small> }
                      @else if (unameState() === 'taken') { <small class="bad">Already taken. Try another.</small> }
                      @else if (unameState() === 'invalid') { <small class="bad">3 to 60 letters, digits or . _ @ -</small> }
                      @if (err('username')) { <small class="bad">{{ err('username') }}</small> }</label>
                    <div>
                      <label class="check"><input type="checkbox" name="op" [(ngModel)]="w.ownPassword" /> I will type the password myself</label>
                      @if (w.ownPassword) {
                        <label>Temporary password<input type="text" name="pw" [(ngModel)]="w.password" autocomplete="off" />@if (err('password')) { <small class="bad">{{ err('password') }}</small> }</label>
                      } @else { <small class="muted">A secure temporary password is generated and shown after hiring.</small> }
                    </div>
                  </div>
                  <p class="hint">Base access comes from the post ({{ pos(w)?.role_name || 'choose a post' }}). The person must choose their own password at first sign-in.</p>
                  @if (canGrant) {
                    <fieldset>
                      <legend>Additional access (your custom roles)</legend>
                      @for (r of customRoles(); track r.role_id) {
                        <label class="check"><input type="checkbox" [name]="'xr' + r.role_id" [checked]="w.extraRoleIds.includes(r.role_id)" (change)="toggleRole(w, r.role_id, $any($event.target).checked)" />
                          <span><b>{{ r.name }}</b> <span class="muted small">{{ r.description || '' }}</span></span></label>
                      } @empty { <span class="muted small">No custom roles yet. Create them in Users &amp; Access.</span> }
                    </fieldset>
                  }
                }
              }
              @case (4) {
                <p class="muted">Mark what the person has already handed over. The rest stays on the checklist.</p>
                <div class="docs">
                  @for (d of docs; track d.key) {
                    <div class="doc">
                      <span>{{ d.label }} @if (d.required(teaching(w))) { <em class="req">required</em> }</span>
                      <span class="seg">
                        @for (s of statuses; track s) {
                          <button type="button" [class.on]="w.docs[d.key] === s" (click)="w.docs[d.key] = s">{{ s }}</button>
                        }
                      </span>
                    </div>
                  }
                </div>
              }
              @case (5) {
                <dl class="dl">
                  <dt>Name</dt><dd>{{ w.firstName }} {{ w.lastName }}</dd>
                  <dt>Phone</dt><dd>{{ w.phone }}{{ w.email ? ' · ' + w.email : '' }}</dd>
                  <dt>Post</dt><dd>{{ pos(w)?.name }}{{ w.designation && w.designation !== pos(w)?.name ? ' (' + w.designation + ')' : '' }}</dd>
                  <dt>Joining</dt><dd>{{ w.joining ? (w.joining | date: 'dd MMM yyyy') : 'Not set' }}</dd>
                  <dt>Salary</dt><dd>{{ salaryText(w) }}</dd>
                  <dt>Login</dt><dd>{{ w.createLogin ? w.username + (w.extraRoleIds.length ? ' + ' + w.extraRoleIds.length + ' extra role(s)' : '') : 'No login' }}</dd>
                  <dt>Documents</dt><dd>{{ docCount(w, 'Received') }} received, {{ docCount(w, 'Waived') }} waived, {{ docCount(w, 'Pending') }} pending</dd>
                </dl>
              }
            }

            <div class="modal__actions">
              <button type="button" class="btn" (click)="closeWizard()">Cancel</button>
              @if (step() > 0) { <button type="button" class="btn" (click)="step.set(step() - 1)">Back</button> }
              @if (step() < steps.length - 1) { <button type="button" class="btn btn--primary" (click)="next(w)">Next</button> }
              @else { <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="submit(w)">Onboard staff</button> }
            </div>
          }
        </div>
      </div>
    }

    @if (detail(); as d) {
      <div class="modal-backdrop" (click)="detail.set(null)">
        <div class="modal modal--wide" (click)="$event.stopPropagation()">
          <div class="card__head">
            <div><h3>{{ d.name }}</h3><p class="muted">{{ d.employee_code }} · {{ d.position }} · joined {{ d.joining_date ? (d.joining_date | date: 'dd MMM yyyy') : '-' }}</p></div>
            <span class="chip" [class.chip--ok]="d.onboarding_status === 'Complete'">{{ d.onboarding_status === 'Complete' ? 'Complete' : 'In progress' }}</span>
          </div>
          <p class="muted small">
            @if (!d.has_login) { No login created. }
            @else { Login <b>{{ d.username }}</b>: {{ d.must_change_password ? 'has not set their own password yet' : (d.last_login_at ? 'last signed in ' + (d.last_login_at | date: 'dd MMM, hh:mm a') : 'ready') }}. }
          </p>
          <div class="docs">
            @for (i of d.items; track i.item_id) {
              <div class="doc">
                <span>{{ i.label }} @if (i.is_required) { <em class="req">required</em> }
                  @if (i.received_on) { <small class="muted">· received {{ i.received_on | date: 'dd MMM' }}</small> }</span>
                <span class="seg">
                  @for (s of statuses; track s) { <button type="button" [class.on]="i.status === s" [disabled]="busy()" (click)="setItem(d, i.item_id, s)">{{ s }}</button> }
                </span>
              </div>
            }
          </div>
          <form class="addrow" (ngSubmit)="addItem(d)">
            <input type="text" name="nl" [(ngModel)]="newLabel" placeholder="Add another document or task" maxlength="150" />
            <label class="check"><input type="checkbox" name="nr" [(ngModel)]="newRequired" /> Required</label>
            <button type="submit" class="btn btn--sm" [disabled]="!newLabel.trim() || busy()">Add</button>
          </form>
          <div class="modal__actions">
            <button type="button" class="btn" (click)="detail.set(null)">Close</button>
            @if (d.onboarding_status !== 'Complete') {
              <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="complete(d)">Mark onboarding complete</button>
            }
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .search { width: 100%; max-width: 360px; margin-bottom: .8rem; }
    .small { font-size: .78rem; } .hint { font-size: .8rem; color: #667085; }
    .acts { display: flex; gap: .4rem; flex-wrap: wrap; }
    .chip--ok { background: #ecfdf3; color: #067647; } .chip--warn { background: #fffaeb; color: #b54708; }
    .warn { color: #b54708; } .bad { color: #b42318; } .ok { color: #067647; }
    .bar { height: 6px; border-radius: 999px; background: #eef1f5; width: 140px; overflow: hidden; margin-bottom: .2rem; }
    .bar span { display: block; height: 100%; background: #16a34a; }
    .modal { max-height: 92vh; overflow: auto; } .modal--wide { max-width: 800px; width: 94vw; }
    .steps { display: flex; gap: .3rem; flex-wrap: wrap; list-style: none; padding: 0; margin: 0 0 1rem; }
    .steps li { font-size: .76rem; font-weight: 700; padding: .25rem .65rem; border-radius: 999px; background: #f1f5f9; color: #667085; }
    .steps li.on { background: #16a34a; color: #fff; } .steps li.done { background: #ecfdf3; color: #067647; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: .8rem; } .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: .8rem; }
    .span2 { grid-column: span 2; }
    @media (max-width: 700px) { .grid2, .grid3 { grid-template-columns: 1fr; } .span2 { grid-column: auto; } }
    label { display: grid; gap: .25rem; font-weight: 600; font-size: .85rem; }
    label.check { display: flex; gap: .5rem; align-items: flex-start; font-weight: 500; padding: .15rem 0; }
    label.check input { width: auto; margin-top: .2rem; }
    fieldset { border: 1px solid #eef1f5; border-radius: 12px; padding: .6rem .8rem; margin: .8rem 0 0; }
    legend { font-weight: 700; font-size: .82rem; padding: 0 .4rem; }
    .checks { display: flex; flex-wrap: wrap; gap: .3rem 1rem; }
    .modes { display: grid; gap: .3rem; margin-bottom: .8rem; }
    .docs { display: grid; gap: .4rem; }
    .doc { display: flex; justify-content: space-between; align-items: center; gap: .8rem; flex-wrap: wrap; padding: .45rem .7rem; border: 1px solid #eef1f5; border-radius: 12px; font-size: .86rem; }
    .req { font-style: normal; font-size: .68rem; font-weight: 800; color: #b54708; background: #fffaeb; border-radius: 999px; padding: .05rem .45rem; margin-left: .3rem; }
    .seg { display: inline-flex; border: 1px solid #e4e7ec; border-radius: 10px; overflow: hidden; }
    .seg button { border: none; background: #fff; padding: .25rem .65rem; font: inherit; font-size: .76rem; cursor: pointer; }
    .seg button.on { background: #16a34a; color: #fff; font-weight: 700; }
    .addrow { display: flex; gap: .6rem; align-items: center; margin-top: .8rem; flex-wrap: wrap; } .addrow input[type=text] { flex: 1; min-width: 200px; }
    .cred { background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 14px; padding: .9rem 1rem; display: grid; gap: .5rem; margin: .8rem 0; }
    .cred div { display: flex; justify-content: space-between; gap: 1rem; } .mono { font-family: ui-monospace, Consolas, monospace; font-size: 1.05rem; letter-spacing: .04em; }
    .dl { display: grid; grid-template-columns: 140px 1fr; gap: .4rem .8rem; } .dl dt { color: #667085; } .dl dd { margin: 0; font-weight: 600; }
  `
})
export class OnboardingComponent {
  private readonly api = inject(OnboardingService);
  private readonly staffApi = inject(StaffService);
  private readonly academic = inject(AcademicService);
  private readonly access = inject(AccessService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthStore);

  protected readonly steps = STEPS;
  protected readonly docs = DOCS;
  protected readonly statuses: ChecklistStatus[] = ['Received', 'Pending', 'Waived'];
  protected readonly canGrant = this.auth.hasPermission('access.manage');

  protected readonly filter = signal<OnboardingState>('InProgress');
  protected readonly search = signal('');
  protected readonly rows = signal<OnboardingRow[]>([]);
  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);

  protected readonly positions = signal<Position[]>([]);
  protected readonly classes = signal<SchoolClass[]>([]);
  protected readonly sections = signal<Section[]>([]);
  protected readonly subjects = signal<Subject[]>([]);
  protected readonly roles = signal<AccessRole[]>([]);
  protected readonly customRoles = computed(() => this.roles().filter((r) => r.is_custom));

  protected readonly wiz = signal<Wizard | null>(null);
  protected readonly step = signal(0);
  protected readonly touched = signal(false);
  protected readonly result = signal<OnboardResult | null>(null);
  protected readonly unameState = signal<'' | 'checking' | 'ok' | 'taken' | 'invalid'>('');
  protected readonly detail = signal<OnboardingDetail | null>(null);
  protected newLabel = '';
  protected newRequired = false;

  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private unameTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.staffApi.positions(true).subscribe((p) => this.positions.set(p?.items ?? []));
    this.academic.listClasses().subscribe((c) => this.classes.set(c));
    this.academic.listSubjects().subscribe((s) => this.subjects.set(s.filter((x) => x.is_active)));
    if (this.canGrant) this.access.roles().subscribe({ next: (r) => this.roles.set(r) });
    this.load();
  }

  // ---- list ----
  private load(): void {
    this.api.list(this.filter(), this.search()).subscribe({ next: (r) => { this.rows.set(r); this.loaded.set(true); }, error: () => this.loaded.set(true) });
  }
  protected setFilter(f: OnboardingState): void { this.filter.set(f); this.load(); }
  protected onSearch(v: string): void { this.search.set(v); clearTimeout(this.searchTimer); this.searchTimer = setTimeout(() => this.load(), 300); }

  // ---- wizard ----
  protected start(): void {
    const first = this.positions().find((p) => p.is_teaching) ?? this.positions()[0];
    const docs: Record<string, ChecklistStatus> = {};
    for (const d of DOCS) docs[d.key] = 'Pending';
    this.step.set(0); this.touched.set(false); this.result.set(null); this.unameState.set(''); this.sections.set([]);
    this.wiz.set({
      firstName: '', lastName: '', gender: '', dob: '', phone: '', email: '', address: '', emergency: '',
      positionId: first?.position_id ?? null, designation: first?.name ?? '', joining: new Date().toLocaleDateString('en-CA'),
      qualification: '', specialization: '', experience: null, ctClassId: null, ctSectionId: null,
      subjects: this.subjects().map((s) => ({ id: s.subject_id, name: s.name, checked: false, classId: null })),
      salaryMode: first?.basic ? 'default' : 'later', basic: null, hra: 0, transport: 0, other: 0, pf: 0, tax: 0, otherDed: 0,
      createLogin: true, username: '', usernameTouched: false, ownPassword: false, password: '', extraRoleIds: [], docs
    });
  }
  protected closeWizard(): void {
    const hired = this.result() !== null;
    this.wiz.set(null); this.result.set(null);
    if (hired) this.load();
  }
  protected pos(w: Wizard): Position | undefined { return this.positions().find((p) => p.position_id === Number(w.positionId)); }
  protected teaching(w: Wizard): boolean { return this.pos(w)?.is_teaching ?? true; }
  protected onPosition(w: Wizard, id: number | null): void {
    w.positionId = id;
    const p = this.pos(w);
    if (p) w.designation = p.name;
    if (!p?.is_teaching) { w.ctClassId = null; w.ctSectionId = null; this.sections.set([]); for (const s of w.subjects) s.checked = false; }
    if (w.salaryMode === 'default' && !p?.basic) w.salaryMode = 'later';
    else if (w.salaryMode === 'later' && p?.basic) w.salaryMode = 'default';
  }
  protected onCtClass(w: Wizard, id: number | null): void {
    w.ctClassId = id; w.ctSectionId = null; this.sections.set([]);
    if (id) this.academic.listSections(Number(id)).subscribe((s) => this.sections.set(s));
  }
  protected toggleRole(w: Wizard, id: number, on: boolean): void { w.extraRoleIds = on ? [...new Set([...w.extraRoleIds, id])] : w.extraRoleIds.filter((x) => x !== id); }

  /** Suggest firstname.lastname until the admin edits the username by hand. */
  protected suggest(w: Wizard): void {
    if (w.usernameTouched) return;
    const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    w.username = [clean(w.firstName), clean(w.lastName)].filter(Boolean).join('.');
    this.checkUsername(w);
  }
  protected onUsername(w: Wizard): void { w.usernameTouched = true; this.checkUsername(w); }
  private checkUsername(w: Wizard): void {
    clearTimeout(this.unameTimer);
    const u = w.username.trim();
    if (!u) { this.unameState.set(''); return; }
    if (!/^[A-Za-z0-9._@-]{3,60}$/.test(u)) { this.unameState.set('invalid'); return; }
    this.unameState.set('checking');
    this.unameTimer = setTimeout(() => {
      this.api.usernameAvailable(u).subscribe({
        next: (r) => { if (w.username.trim() === u) this.unameState.set(r?.available ? 'ok' : 'taken'); },
        error: () => this.unameState.set('')
      });
    }, 350);
  }

  protected gross(w: Wizard): number { return (Number(w.basic) || 0) + (Number(w.hra) || 0) + (Number(w.transport) || 0) + (Number(w.other) || 0); }
  protected deductions(w: Wizard): number { return (Number(w.pf) || 0) + (Number(w.tax) || 0) + (Number(w.otherDed) || 0); }
  protected salaryText(w: Wizard): string {
    return w.salaryMode === 'default' ? `Post salary (net ${this.pos(w)?.net})` : w.salaryMode === 'custom' ? `Basic ${w.basic}, net ${this.gross(w) - this.deductions(w)}` : 'To be set later';
  }
  protected docCount(w: Wizard, s: ChecklistStatus): number { return Object.values(w.docs).filter((x) => x === s).length; }

  private errors(w: Wizard, step: number): Record<string, string> {
    const e: Record<string, string> = {};
    if (step === 0) {
      if (!w.firstName.trim()) e['firstName'] = 'First name is required.';
      else if (!/^[\p{L}][\p{L} .'-]*$/u.test(w.firstName.trim())) e['firstName'] = 'Use letters only.';
      if (w.lastName.trim() && !/^[\p{L}][\p{L} .'-]*$/u.test(w.lastName.trim())) e['lastName'] = 'Use letters only.';
      const digits = w.phone.replace(/\D/g, '');
      if (!w.phone.trim()) e['phone'] = 'Phone number is required.';
      else if (digits.length < 7 || digits.length > 15 || !/^[0-9+\-\s()]+$/.test(w.phone)) e['phone'] = 'Enter a valid phone number (7-15 digits).';
      if (w.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(w.email.trim())) e['email'] = 'Enter a valid email address.';
      if (w.dob) { const max = new Date(); max.setFullYear(max.getFullYear() - 16); if (new Date(w.dob) > max) e['dob'] = 'Staff member must be at least 16 years old.'; }
      if (w.emergency.trim() && w.emergency.replace(/\D/g, '').length < 7) e['emergency'] = 'Enter a valid contact number.';
    } else if (step === 1) {
      if (!w.positionId) e['position'] = 'Choose a post.';
      if (w.experience !== null && (Number(w.experience) < 0 || Number(w.experience) > 60)) e['experience'] = 'Enter 0 to 60 years.';
    } else if (step === 2) {
      if (w.salaryMode === 'custom' && !(Number(w.basic) > 0)) e['basic'] = 'Basic salary must be more than 0.';
    } else if (step === 3 && w.createLogin) {
      if (!/^[A-Za-z0-9._@-]{3,60}$/.test(w.username.trim())) e['username'] = 'Enter a valid username.';
      else if (this.unameState() === 'taken') e['username'] = 'This username is already taken.';
      if (w.ownPassword && (w.password.length < 8 || !/[A-Za-z]/.test(w.password) || !/\d/.test(w.password))) e['password'] = 'At least 8 characters with letters and numbers.';
    }
    return e;
  }
  protected err(key: string): string {
    const w = this.wiz();
    return w && this.touched() ? (this.errors(w, this.step())[key] ?? '') : '';
  }
  protected next(w: Wizard): void {
    this.touched.set(true);
    if (Object.keys(this.errors(w, this.step())).length) { this.notify.error('Please fix the highlighted fields.'); return; }
    this.touched.set(false);
    this.step.set(this.step() + 1);
  }

  protected submit(w: Wizard): void {
    for (let s = 0; s <= 3; s++) {
      if (Object.keys(this.errors(w, s)).length) { this.step.set(s); this.touched.set(true); this.notify.error('Please fix the highlighted fields.'); return; }
    }
    const teaching = this.teaching(w);
    const body: OnboardRequest = {
      PositionId: Number(w.positionId), ApplyDefaultSalary: w.salaryMode === 'default',
      FirstName: w.firstName.trim(), LastName: w.lastName.trim() || null, Gender: w.gender || null, DateOfBirth: w.dob || null,
      Phone: w.phone.trim(), Email: w.email.trim() || null, Address: w.address.trim() || null, EmergencyContact: w.emergency.trim() || null,
      Designation: w.designation.trim() || null, Qualification: w.qualification.trim() || null, Specialization: w.specialization.trim() || null,
      ExperienceYears: w.experience === null || (w.experience as unknown) === '' ? null : Number(w.experience), JoiningDate: w.joining || null,
      ClassTeacherClassId: teaching && w.ctClassId ? Number(w.ctClassId) : null, ClassTeacherSectionId: teaching && w.ctSectionId ? Number(w.ctSectionId) : null,
      Subjects: (teaching ? w.subjects : []).filter((s) => s.checked).map((s) => ({ SubjectId: s.id, ClassId: s.classId ? Number(s.classId) : null })),
      CreateLogin: w.createLogin, Username: w.createLogin ? w.username.trim() : null, Password: w.createLogin && w.ownPassword ? w.password : null,
      Salary: w.salaryMode === 'custom'
        ? { Basic: Number(w.basic), Hra: Number(w.hra) || 0, Transport: Number(w.transport) || 0, OtherAllowance: Number(w.other) || 0, Pf: Number(w.pf) || 0, Tax: Number(w.tax) || 0, OtherDeduction: Number(w.otherDed) || 0, Note: 'Set at hiring' }
        : null,
      ExtraRoleIds: w.createLogin ? w.extraRoleIds : [],
      Documents: Object.entries(w.docs).filter(([, s]) => s !== 'Pending').map(([Key, Status]) => ({ Key, Status }))
    };
    this.busy.set(true);
    this.api.onboard(body).subscribe({
      next: (r) => { this.busy.set(false); if (r) { this.result.set(r); this.load(); } },
      error: () => this.busy.set(false)
    });
  }

  // ---- credentials hand-over ----
  private message(r: OnboardResult): string {
    const lines = [`Welcome to ${this.auth.tenantName() ?? 'our school'}, ${r.name}!`, `Sign in at ${location.origin}`, `Username: ${r.username}`];
    if (r.temporary_password) lines.push(`Temporary password: ${r.temporary_password}`);
    lines.push('You will be asked to choose your own password at the first sign-in.');
    return lines.join('\n');
  }
  protected copyCredentials(r: OnboardResult): void {
    void navigator.clipboard?.writeText(this.message(r)).then(() => this.notify.success('Copied.'), () => this.notify.error('Could not copy. Select and copy the text manually.'));
  }
  protected waLink(r: OnboardResult): string | null {
    const digits = (r.phone ?? '').replace(/\D/g, '');
    if (digits.length < 10) return null;
    const num = digits.length === 10 ? '91' + digits : digits;   // 10-digit numbers are taken as Indian mobiles
    return `https://wa.me/${num}?text=${encodeURIComponent(this.message(r))}`;
  }
  protected printSheet(r: OnboardResult): void {
    const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
    const w = window.open('', '_blank', 'width=640,height=720');
    if (!w) { this.notify.error('Allow pop-ups to print the sheet.'); return; }
    w.document.write(`<!doctype html><title>Login details</title><body style="font-family:Arial,sans-serif;padding:32px;max-width:520px">
      <h2>${esc(this.auth.tenantName() ?? 'School')}</h2><h3>Login details for ${esc(r.name)}</h3>
      <p>Employee code: <b>${esc(r.employee_code)}</b><br>Post: ${esc(r.position)}</p>
      <p>Sign in at: <b>${esc(location.origin)}</b><br>Username: <b>${esc(r.username ?? '')}</b><br>
      ${r.temporary_password ? `Temporary password: <b style="font-family:monospace;font-size:18px">${esc(r.temporary_password)}</b>` : 'Password: as told to you'}</p>
      <p style="color:#555">You will be asked to choose your own password at the first sign-in. Keep this sheet safe and destroy it afterwards.</p></body>`);
    w.document.close(); w.focus(); w.print();
  }

  // ---- checklist ----
  protected openAfterHire(teacherId: number): void { this.closeWizard(); this.openDetail(teacherId); }
  protected openDetail(id: number): void { this.api.get(id).subscribe((d) => { if (d) this.detail.set(d); }); }
  private reload(id: number): void { this.api.get(id).subscribe({ next: (d) => { this.busy.set(false); if (d) this.detail.set(d); this.load(); }, error: () => this.busy.set(false) }); }
  protected setItem(d: OnboardingDetail, itemId: number, status: string): void {
    this.busy.set(true);
    this.api.setItem(d.teacher_id, itemId, status, null).subscribe({ next: () => this.reload(d.teacher_id), error: () => this.busy.set(false) });
  }
  protected addItem(d: OnboardingDetail): void {
    if (!this.newLabel.trim()) return;
    this.busy.set(true);
    this.api.addItem(d.teacher_id, this.newLabel.trim(), this.newRequired).subscribe({
      next: () => { this.newLabel = ''; this.newRequired = false; this.reload(d.teacher_id); },
      error: () => this.busy.set(false)
    });
  }
  protected complete(d: OnboardingDetail): void {
    const pending = d.items.filter((i) => i.is_required && i.status === 'Pending');
    const force = pending.length > 0;
    if (force && !confirm(`${pending.length} required item(s) are still pending (${pending.map((p) => p.label).join(', ')}). Complete the onboarding anyway?`)) return;
    this.busy.set(true);
    this.api.complete(d.teacher_id, force).subscribe({
      next: () => { this.notify.success('Onboarding complete.'); this.reload(d.teacher_id); },
      error: () => this.busy.set(false)
    });
  }
}
