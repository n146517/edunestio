import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TeacherService } from './teacher.service';
import { StaffService } from '../data/staff.service';
import { Position } from '../../../core/models/staff.models';
import { AcademicService } from '../../academic/data/academic.service';
import { AuthStore } from '../../../core/auth/auth.store';
import { NotificationService } from '../../../core/services/notification.service';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { shrinkPhoto } from '../../../shared/util/photo';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { SchoolClass, Section, Subject } from '../../../core/models/api.models';
import { TeacherDetail, TeacherPage, TeacherRow, TeacherStatus, TeacherUpsert } from '../../../core/models/school.models';

interface SubjectPick { id: number; name: string; checked: boolean; classId: number | null; }

interface Form {
  id: number | null; positionId: number | null; applySalary: boolean;
  firstName: string; lastName: string; gender: string; dob: string;
  phone: string; email: string; address: string; emergency: string;
  designation: string; qualification: string; specialization: string; experience: number | null; joining: string;
  ctClassId: number | null; ctSectionId: number | null;
  subjects: SubjectPick[];
  createLogin: boolean; hasLogin: boolean; username: string; password: string; confirm: string;
}

const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

@Component({
  selector: 'app-teachers',
  imports: [FormsModule, DatePipe, ModalComponent],
  templateUrl: './teachers.component.html'
})
export class TeachersComponent {
  private readonly api = inject(TeacherService);
  private readonly academic = inject(AcademicService);
  private readonly staffApi = inject(StaffService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  protected readonly store = inject(AuthStore);

  protected readonly canManage = this.store.hasPermission('teacher.manage');
  protected readonly today = new Date().toLocaleDateString('en-CA');
  protected readonly statuses: TeacherStatus[] = ['Active', 'OnLeave', 'Inactive', 'Resigned'];
  protected readonly days = DAYS;

  protected readonly page = signal<TeacherPage | null>(null);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly classes = signal<SchoolClass[]>([]);
  protected readonly sections = signal<Section[]>([]);
  protected readonly subjects = signal<Subject[]>([]);
  protected readonly positions = signal<Position[]>([]);
  protected posFilter: number | null = null;

  protected search = '';
  protected statusFilter = '';
  protected subjectFilter: number | null = null;
  protected readonly pageNo = signal(1);
  protected readonly pageCount = computed(() => { const p = this.page(); return p ? Math.max(1, Math.ceil(p.total / p.page_size)) : 1; });
  private timer: ReturnType<typeof setTimeout> | undefined;

  protected readonly form = signal<Form | null>(null);
  protected readonly touched = signal(false);
  protected readonly detail = signal<TeacherDetail | null>(null);
  protected readonly statusForm = signal<{ id: number; name: string; status: TeacherStatus; reason: string } | null>(null);
  protected readonly pwForm = signal<{ id: number; name: string; password: string; confirm: string } | null>(null);

  constructor() {
    this.staffApi.positions(false).subscribe((p) => this.positions.set(p?.items ?? []));
    this.academic.listClasses().subscribe((c) => this.classes.set(c));
    this.academic.listSubjects().subscribe((s) => this.subjects.set(s.filter((x) => x.is_active)));
    this.load();
  }

  // ---------------- list ----------------
  protected load(page = 1): void {
    this.pageNo.set(page);
    this.loading.set(true);
    this.api.list({ search: this.search.trim(), status: this.statusFilter, subjectId: this.subjectFilter ?? undefined, positionId: this.posFilter ?? undefined, page, pageSize: 10 }).subscribe({
      next: (p) => { this.page.set(p); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  protected onSearch(): void { clearTimeout(this.timer); this.timer = setTimeout(() => this.load(1), 300); }
  protected resetFilters(): void { this.search = ''; this.statusFilter = ''; this.subjectFilter = null; this.posFilter = null; this.load(1); }
  protected fullName(t: { first_name: string; last_name: string | null }): string { return `${t.first_name} ${t.last_name ?? ''}`.trim(); }
  protected initials(t: { first_name: string; last_name: string | null }): string { return ((t.first_name?.[0] ?? '') + (t.last_name?.[0] ?? '')).toUpperCase(); }
  protected d10(v: string | null | undefined): string { return v ? v.slice(0, 10) : ''; }
  protected statusLabel(s: string): string { return s === 'OnLeave' ? 'On leave' : s; }

  // ---------------- create / edit ----------------
  protected openNew(): void {
    this.touched.set(false);
    this.sections.set([]);
    this.form.set(this.blank());
  }

  protected pos(f: { positionId: number | null }): Position | undefined { return this.positions().find((p) => p.position_id === (f.positionId === null ? -1 : Number(f.positionId))); }
  protected teaching(f: { positionId: number | null }): boolean { return this.pos(f)?.is_teaching ?? true; }
  protected activePositions(f: { positionId: number | null }): Position[] { return this.positions().filter((p) => p.is_active || p.position_id === Number(f.positionId)); }

  protected onPosition(f: Form): void {
    if (!this.teaching(f)) { f.ctClassId = null; f.ctSectionId = null; this.sections.set([]); for (const s of f.subjects) s.checked = false; }
    if (f.positionId !== null) f.designation = this.pos(f)?.name ?? f.designation;
  }

  private blank(): Form {
    const first = this.positions().find((p) => p.is_active && p.is_teaching) ?? this.positions().find((p) => p.is_active);
    return {
      id: null, positionId: first?.position_id ?? null, applySalary: true, firstName: '', lastName: '', gender: '', dob: '', phone: '', email: '', address: '', emergency: '',
      designation: first?.name ?? '', qualification: '', specialization: '', experience: null, joining: this.today,
      ctClassId: null, ctSectionId: null,
      subjects: this.subjects().map((s) => ({ id: s.subject_id, name: s.name, checked: false, classId: null })),
      createLogin: true, hasLogin: false, username: '', password: '', confirm: ''
    };
  }

  protected openEdit(id: number): void {
    this.api.get(id).subscribe((t) => {
      if (!t) return;
      const f = this.blank();
      Object.assign(f, {
        id: t.teacher_id, positionId: t.position_id, applySalary: false, firstName: t.first_name, lastName: t.last_name ?? '', gender: t.gender ?? '', dob: this.d10(t.date_of_birth),
        phone: t.phone ?? '', email: t.email ?? '', address: t.address ?? '', emergency: t.emergency_contact ?? '',
        designation: t.designation ?? '', qualification: t.qualification ?? '', specialization: t.specialization ?? '',
        experience: t.experience_years, joining: this.d10(t.joining_date), ctClassId: t.class_teacher_class_id, ctSectionId: t.class_teacher_section_id,
        createLogin: false, hasLogin: t.has_login
      });
      for (const s of t.subjects) {
        const p = f.subjects.find((x) => x.id === s.subject_id);
        if (p) { p.checked = true; p.classId = s.class_id; }
      }
      this.touched.set(false);
      this.sections.set([]);
      if (t.class_teacher_class_id) this.academic.listSections(t.class_teacher_class_id).subscribe((s) => this.sections.set(s));
      this.detail.set(null);
      this.form.set(f);
    });
  }

  protected onCtClass(f: Form): void {
    f.ctSectionId = null;
    this.sections.set([]);
    if (f.ctClassId) this.academic.listSections(Number(f.ctClassId)).subscribe((s) => this.sections.set(s));
  }

  protected errors(f: Form): Record<string, string> {
    const e: Record<string, string> = {};
    if (!f.positionId) e['position'] = 'Choose a position.';
    if (!f.firstName.trim()) e['firstName'] = 'First name is required.';
    else if (!/^[\p{L}][\p{L} .'-]*$/u.test(f.firstName.trim())) e['firstName'] = 'Use letters only.';
    if (f.lastName.trim() && !/^[\p{L}][\p{L} .'-]*$/u.test(f.lastName.trim())) e['lastName'] = 'Use letters only.';
    const digits = f.phone.replace(/\D/g, '');
    if (!f.phone.trim()) e['phone'] = 'Phone number is required.';
    else if (digits.length < 7 || digits.length > 15 || !/^[0-9+\-\s()]+$/.test(f.phone)) e['phone'] = 'Enter a valid phone number (7-15 digits).';
    if (f.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) e['email'] = 'Enter a valid email address.';
    if (f.dob) {
      const max = new Date(); max.setFullYear(max.getFullYear() - 16);
      if (new Date(f.dob) > max) e['dob'] = 'Teacher must be at least 16 years old.';
    }
    if (f.experience !== null && (Number(f.experience) < 0 || Number(f.experience) > 60)) e['experience'] = 'Enter 0 to 60 years.';
    if (f.emergency.trim() && f.emergency.replace(/\D/g, '').length < 7) e['emergency'] = 'Enter a valid contact number.';
    if (f.ctSectionId && !f.ctClassId) e['ct'] = 'Select the class first.';
    if (f.createLogin && !f.hasLogin) {
      if (!/^[A-Za-z0-9._-]{3,50}$/.test(f.username.trim())) e['username'] = 'Use 3-50 letters, numbers, . _ or -';
      if (f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) e['password'] = 'At least 8 characters with letters and numbers.';
      else if (f.password !== f.confirm) e['confirm'] = 'Passwords do not match.';
    }
    return e;
  }

  protected save(): void {
    const f = this.form();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.errors(f)).length) { this.notify.error('Please fix the highlighted fields.'); return; }
    const teaching = this.teaching(f);
    const body: TeacherUpsert = {
      TeacherId: f.id, PositionId: Number(f.positionId), ApplyDefaultSalary: !f.id && f.applySalary, FirstName: f.firstName.trim(), LastName: f.lastName.trim() || null, Gender: f.gender || null, DateOfBirth: f.dob || null,
      Phone: f.phone.trim(), Email: f.email.trim() || null, Address: f.address.trim() || null, EmergencyContact: f.emergency.trim() || null,
      Designation: f.designation.trim() || null, Qualification: f.qualification.trim() || null, Specialization: f.specialization.trim() || null,
      ExperienceYears: f.experience === null || (f.experience as unknown) === '' ? null : Number(f.experience), JoiningDate: f.joining || null,
      ClassTeacherClassId: teaching && f.ctClassId ? Number(f.ctClassId) : null, ClassTeacherSectionId: teaching && f.ctSectionId ? Number(f.ctSectionId) : null,
      Subjects: (teaching ? f.subjects : []).filter((s) => s.checked).map((s) => ({ SubjectId: s.id, ClassId: s.classId ? Number(s.classId) : null })),
      CreateLogin: f.createLogin && !f.hasLogin, Username: f.username.trim() || null, Password: f.password || null
    };
    this.busy.set(true);
    this.api.save(body).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess) { this.notify.success(f.id ? 'Staff member updated.' : 'Staff member added.'); this.form.set(null); this.load(this.pageNo()); }
        else this.notify.error(r.resultCodeDescription ?? 'Could not save the teacher.');
      },
      error: () => this.busy.set(false)
    });
  }

  // ---------------- detail ----------------
  protected view(id: number): void {
    this.photo.set(null);
    this.api.get(id).subscribe((t) => this.detail.set(t));
    this.api.photo(id).subscribe({ next: (p) => this.photo.set(p), error: () => undefined });
  }

  // ---------------- photo (also printed on the staff ID card) ----------------
  protected readonly photo = signal<string | null>(null);
  protected readonly photoBusy = signal(false);

  protected onPhotoSelected(t: TeacherDetail, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    shrinkPhoto(file).then((dataUrl) => this.savePhoto(t, dataUrl)).catch((e: Error) => this.notify.error(e.message));
  }

  protected removePhoto(t: TeacherDetail): void { this.savePhoto(t, null); }

  private savePhoto(t: TeacherDetail, dataUrl: string | null): void {
    this.photoBusy.set(true);
    this.api.setPhoto(t.teacher_id, dataUrl).subscribe({
      next: (r) => {
        this.photoBusy.set(false);
        if (r.isSuccess) { this.photo.set(dataUrl); this.notify.success(dataUrl ? 'Photo saved.' : 'Photo removed.'); }
        else this.notify.error(r.resultCodeDescription ?? 'Could not save the photo.');
      },
      error: (e: { error?: { resultCodeDescription?: string } }) => { this.photoBusy.set(false); this.notify.error(e?.error?.resultCodeDescription ?? 'Could not save the photo.'); }
    });
  }

  protected timetableCell(t: TeacherDetail, day: number): TeacherDetail['timetable'] { return t.timetable.filter((x) => x.day_of_week === day); }
  protected activeDays(t: TeacherDetail): number[] { return [1, 2, 3, 4, 5, 6].filter((d) => this.timetableCell(t, d).length > 0); }

  // ---------------- status ----------------
  protected openStatus(t: { teacher_id: number; first_name: string; last_name: string | null; status: TeacherStatus }): void {
    this.touched.set(false);
    this.statusForm.set({ id: t.teacher_id, name: this.fullName(t), status: t.status, reason: '' });
  }

  protected statusError(f: { status: string; reason: string }): string | null {
    return (f.status === 'Inactive' || f.status === 'Resigned') && !f.reason.trim() ? 'A reason is required.' : null;
  }

  protected async saveStatus(): Promise<void> {
    const f = this.statusForm();
    if (!f) return;
    this.touched.set(true);
    if (this.statusError(f)) return;
    if (f.status === 'Inactive' || f.status === 'Resigned') {
      const c = await this.confirm.ask({ title: `Mark ${f.name} as ${f.status}?`, message: 'Their login is disabled immediately and they are signed out. Class-teacher assignment is cleared.', confirmText: 'Confirm', danger: true });
      if (!c.ok) return;
    }
    this.busy.set(true);
    this.api.setStatus(f.id, f.status, f.reason.trim() || null).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess) { this.notify.success('Status updated.'); this.statusForm.set(null); this.detail.set(null); this.load(this.pageNo()); } else this.notify.error(r.resultCodeDescription ?? 'Failed.');
      },
      error: () => this.busy.set(false)
    });
  }

  // ---------------- password ----------------
  protected openPw(t: { teacher_id: number; first_name: string; last_name: string | null }): void {
    this.touched.set(false);
    this.pwForm.set({ id: t.teacher_id, name: this.fullName(t), password: '', confirm: '' });
  }

  protected pwErrors(f: { password: string; confirm: string }): { password?: string; confirm?: string } {
    const e: { password?: string; confirm?: string } = {};
    if (f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) e.password = 'At least 8 characters with letters and numbers.';
    else if (f.password !== f.confirm) e.confirm = 'Passwords do not match.';
    return e;
  }

  protected savePw(): void {
    const f = this.pwForm();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.pwErrors(f)).length) return;
    this.busy.set(true);
    this.api.resetPassword(f.id, f.password).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Password reset. They are signed out everywhere.'); this.pwForm.set(null); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  // ---------------- delete ----------------
  protected async remove(t: { teacher_id: number; first_name: string; last_name: string | null }): Promise<void> {
    const c = await this.confirm.ask({
      title: 'Delete staff member?',
      message: `${this.fullName(t)} will be removed permanently and their login disabled. Staff with timetable or assignment history cannot be deleted; mark them Inactive instead.`,
      confirmText: 'Delete', danger: true
    });
    if (!c.ok) return;
    this.api.remove(t.teacher_id).subscribe((r) => {
      if (r.isSuccess) { this.notify.success('Staff member deleted.'); this.detail.set(null); this.load(1); } else this.notify.error(r.resultCodeDescription ?? 'Failed.');
    });
  }
}
