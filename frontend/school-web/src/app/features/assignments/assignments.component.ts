import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { AssignmentService } from './data/assignment.service';
import { TimetableService } from '../timetable/data/timetable.service';
import { AcademicService } from '../academic/data/academic.service';
import { AuthStore } from '../../core/auth/auth.store';
import { NotificationService } from '../../core/services/notification.service';
import {
  Assignment, AssignmentSubmission, SchoolClass, Section, Subject, Teacher
} from '../../core/models/api.models';
import { ConfirmService } from '../../shared/ui/confirm.service';
import { ModalComponent } from '../../shared/ui/modal.component';

type LoadState = 'loading' | 'success' | 'error';

/** Staff: create/list assignments, review and grade submissions. */
@Component({
  selector: 'app-assignments',
  imports: [FormsModule, DatePipe, ModalComponent],
  templateUrl: './assignments.component.html',
  styleUrl: './assignments.component.scss'
})
export class AssignmentsComponent {
  private readonly api = inject(AssignmentService);
  private readonly dialog = inject(ConfirmService);
  private readonly tt = inject(TimetableService);
  private readonly academic = inject(AcademicService);
  private readonly notify = inject(NotificationService);
  protected readonly store = inject(AuthStore);

  protected readonly state = signal<LoadState>('loading');
  protected readonly items = signal<Assignment[]>([]);
  protected readonly classes = signal<SchoolClass[]>([]);
  protected readonly sections = signal<Section[]>([]);
  protected readonly subjects = signal<Subject[]>([]);
  protected readonly teachers = signal<Teacher[]>([]);

  protected filterClassId = 0;

  protected readonly canManage = this.store.hasPermission('assignment.manage');

  // Create/edit dialog.
  protected readonly editorOpen = signal(false);
  protected editId: number | null = null;
  protected fClassId = 0;
  protected fSectionId = 0;
  protected fSubjectId = 0;
  protected fTeacherId = 0;
  protected fTitle = '';
  protected fDesc = '';
  protected fDue = '';
  protected fMax: number | null = null;
  protected readonly touched = signal(false);

  /** Field errors of the assignment editor (shown after the first save attempt). */
  protected errs(): Record<string, string> {
    const e: Record<string, string> = {};
    if (!this.fClassId) e['class'] = 'Choose a class.';
    if (!this.fTitle.trim()) e['title'] = 'Title is required.';
    else if (this.fTitle.trim().length < 3) e['title'] = 'Title is too short.';
    if (this.fMax !== null && (this.fMax as unknown) !== '' && (isNaN(Number(this.fMax)) || Number(this.fMax) <= 0 || Number(this.fMax) > 1000)) e['max'] = 'Max marks must be between 1 and 1000.';
    if (this.fDue && !this.editId && this.fDue < new Date().toISOString().slice(0, 10)) e['due'] = 'Due date cannot be in the past.';
    return e;
  }
  protected readonly editSections = signal<Section[]>([]);
  protected readonly busy = signal(false);

  // Submissions dialog.
  protected readonly subsOpen = signal(false);
  protected readonly subsFor = signal<Assignment | null>(null);
  protected readonly subs = signal<AssignmentSubmission[]>([]);
  protected readonly subsLoading = signal(false);

  constructor() {
    this.academic.listClasses().subscribe((c) => this.classes.set(c));
    this.academic.listSubjects().subscribe((s) => this.subjects.set(s.filter((x) => x.is_active)));
    if (this.canManage) this.tt.teachers().subscribe((t) => this.teachers.set(t));
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.api.list({ classId: this.filterClassId || undefined }).subscribe({
      next: (a) => { this.items.set(a); this.state.set('success'); },
      error: () => this.state.set('error')
    });
  }

  // ---- Create / edit ----
  protected openCreate(): void {
    this.touched.set(false);
    this.editId = null;
    this.fClassId = 0; this.fSectionId = 0; this.fSubjectId = 0; this.fTeacherId = 0;
    this.fTitle = ''; this.fDesc = ''; this.fDue = ''; this.fMax = null;
    this.editSections.set([]);
    this.editorOpen.set(true);
  }

  protected openEdit(a: Assignment): void {
    this.touched.set(false);
    this.editId = a.assignment_id;
    this.fClassId = a.class_id; this.fSectionId = a.section_id ?? 0;
    this.fSubjectId = a.subject_id ?? 0; this.fTeacherId = a.teacher_id ?? 0;
    this.fTitle = a.title; this.fDesc = a.description ?? '';
    this.fDue = a.due_date ? a.due_date.substring(0, 10) : '';
    this.fMax = a.max_marks;
    this.editSections.set([]);
    if (a.class_id) this.academic.listSections(a.class_id).subscribe((s) => this.editSections.set(s));
    this.editorOpen.set(true);
  }

  protected onEditClassChange(): void {
    this.fSectionId = 0;
    this.editSections.set([]);
    if (this.fClassId) this.academic.listSections(this.fClassId).subscribe((s) => this.editSections.set(s));
  }

  protected closeEditor(): void { this.editorOpen.set(false); }

  protected saveAssignment(): void {
    this.touched.set(true);
    if (Object.keys(this.errs()).length) { this.notify.error('Please fix the highlighted fields.'); return; }
    if (this.busy()) return;
    this.busy.set(true);
    this.api.save({
      AssignmentId: this.editId,
      ClassId: this.fClassId,
      SectionId: this.fSectionId || null,
      SubjectId: this.fSubjectId || null,
      TeacherId: this.fTeacherId || null,
      Title: this.fTitle.trim(),
      Description: this.fDesc || null,
      DueDate: this.fDue || null,
      MaxMarks: this.fMax
    }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.isSuccess) { this.notify.success('Assignment saved.'); this.closeEditor(); this.load(); }
        else this.notify.error(res.resultCodeDescription ?? 'Could not save.');
      },
      error: () => this.busy.set(false)
    });
  }

  protected async deleteAssignment(a: Assignment): Promise<void> {
    if (!(await this.dialog.yes('Delete assignment?', `"${a.title}" and all its submissions will be removed.`, { danger: true, confirmText: 'Delete' }))) return;
    this.api.delete(a.assignment_id).subscribe({
      next: (res) => {
        if (res.isSuccess) { this.notify.success('Deleted.'); this.load(); }
        else this.notify.error(res.resultCodeDescription ?? 'Could not delete.');
      }
    });
  }

  // ---- Submissions / grading ----
  protected openSubmissions(a: Assignment): void {
    this.subsFor.set(a);
    this.subs.set([]);
    this.subsOpen.set(true);
    this.subsLoading.set(true);
    this.api.submissions(a.assignment_id).subscribe({
      next: (s) => { this.subs.set(s); this.subsLoading.set(false); },
      error: () => this.subsLoading.set(false)
    });
  }

  protected closeSubs(): void { this.subsOpen.set(false); }

  protected async grade(row: AssignmentSubmission): Promise<void> {
    if (!row.submission_id) { this.notify.info('This student has not submitted yet.'); return; }
    const max = this.subsFor()?.max_marks ?? undefined;
    const r = await this.dialog.ask({
      title: 'Grade submission',
      message: `${row.first_name} ${row.last_name}` + (max ? ` · out of ${max}` : ''),
      confirmText: 'Save grade', tone: 'info',
      fields: [
        { key: 'marks', label: 'Marks', type: 'number', min: 0, max: max ?? undefined, value: row.marks, placeholder: max ? `0 – ${max}` : 'Marks' },
        { key: 'feedback', label: 'Feedback (optional)', type: 'textarea', maxLength: 500, value: row.feedback ?? '' }
      ]
    });
    if (!r.ok) return;
    const marks = r.values['marks'] === '' ? null : Number(r.values['marks']);
    const feedback = r.values['feedback'] || null;
    this.api.grade(row.submission_id, marks, feedback).subscribe({
      next: (res) => {
        if (res.isSuccess) {
          this.notify.success('Graded.');
          const a = this.subsFor();
          if (a) this.openSubmissionsRefresh(a.assignment_id);
        } else this.notify.error(res.resultCodeDescription ?? 'Could not grade.');
      }
    });
  }

  private openSubmissionsRefresh(assignmentId: number): void {
    this.api.submissions(assignmentId).subscribe((s) => this.subs.set(s));
  }

  protected submittedCount(): number {
    return this.subs().filter((s) => s.status).length;
  }
}
