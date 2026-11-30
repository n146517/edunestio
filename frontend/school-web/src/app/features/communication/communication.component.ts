import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CommunicationService } from './data/communication.service';
import { AcademicService } from '../academic/data/academic.service';
import { AuthStore } from '../../core/auth/auth.store';
import { NotificationService } from '../../core/services/notification.service';
import { ConfirmService } from '../../shared/ui/confirm.service';
import { ModalComponent } from '../../shared/ui/modal.component';
import { SendResultComponent, waLink } from './ui/send-result.component';
import { SchoolClass, Section } from '../../core/models/api.models';
import { ActivityRow, CommConfig, OutboxPage, OutboxRow, SendSummary } from '../../core/models/school.models';

type Tab = 'activities' | 'announce' | 'log';

interface ActForm {
  id: number | null; title: string; type: string; start: string; end: string; time: string; venue: string; classId: number | null; description: string;
}

const ICONS: Record<string, string> = { Event: '🎉', Holiday: '🏖️', Sports: '🏅', Meeting: '👥', Notice: '📢', Cultural: '🎭' };

@Component({
  selector: 'app-communication',
  imports: [FormsModule, DatePipe, ModalComponent, SendResultComponent],
  templateUrl: './communication.component.html'
})
export class CommunicationComponent {
  private readonly api = inject(CommunicationService);
  private readonly academic = inject(AcademicService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  protected readonly store = inject(AuthStore);

  protected readonly canManage = this.store.hasPermission('communication.manage');
  protected readonly types = Object.keys(ICONS);
  protected readonly today = new Date().toLocaleDateString('en-CA');

  protected readonly tab = signal<Tab>('activities');
  protected readonly busy = signal(false);
  protected readonly touched = signal(false);
  protected readonly config = signal<CommConfig | null>(null);
  protected readonly classes = signal<SchoolClass[]>([]);
  protected readonly sections = signal<Section[]>([]);
  protected readonly result = signal<{ title: string; summary: SendSummary } | null>(null);

  // activities
  protected readonly activities = signal<ActivityRow[]>([]);
  protected scope = 'upcoming';
  protected typeFilter = '';
  protected actSearch = '';
  protected readonly actForm = signal<ActForm | null>(null);

  // announcement
  protected annClass: number | null = null;
  protected annSection: number | null = null;
  protected readonly annText = signal('');
  protected readonly annTouched = signal(false);

  // log
  protected readonly log = signal<OutboxPage | null>(null);
  protected lf = { category: '', status: '', search: '', page: 1 };
  protected readonly viewMsg = signal<OutboxRow | null>(null);
  protected readonly logPages = computed(() => { const l = this.log(); return l ? Math.max(1, Math.ceil(l.total / l.page_size)) : 1; });

  constructor() {
    this.api.config().subscribe((c) => this.config.set(c));
    this.academic.listClasses().subscribe((c) => this.classes.set(c));
    this.loadActivities();
  }

  protected icon(t: string): string { return ICONS[t] ?? '📌'; }
  protected d10(v: string | null | undefined): string { return v ? v.slice(0, 10) : ''; }
  protected wa(m: OutboxRow): string { return waLink(m.phone ?? '', m.body); }

  protected setTab(t: Tab): void {
    this.tab.set(t);
    if (t === 'log') this.loadLog(1);
    if (t === 'activities') this.loadActivities();
  }

  // ================= activities =================
  protected loadActivities(): void {
    this.api.activities({ scope: this.scope, type: this.typeFilter, search: this.actSearch.trim() }).subscribe((a) => this.activities.set(a));
  }

  protected openAct(a?: ActivityRow): void {
    this.touched.set(false);
    this.actForm.set({
      id: a?.activity_id ?? null, title: a?.title ?? '', type: a?.activity_type ?? 'Event', start: this.d10(a?.start_date) || this.today,
      end: this.d10(a?.end_date), time: (a?.start_time ?? '').slice(0, 5), venue: a?.venue ?? '', classId: a?.class_id ?? null, description: a?.description ?? ''
    });
  }

  protected actErrors(f: ActForm): Record<string, string> {
    const e: Record<string, string> = {};
    if (!f.title.trim()) e['title'] = 'Title is required.'; else if (f.title.length > 200) e['title'] = 'Max 200 characters.';
    if (!f.start) e['start'] = 'Start date is required.';
    if (f.end && f.start && f.end < f.start) e['end'] = 'End date cannot be before the start date.';
    if (f.description.length > 1500) e['description'] = 'Max 1500 characters.';
    return e;
  }

  protected saveAct(): void {
    const f = this.actForm();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.actErrors(f)).length) return;
    this.busy.set(true);
    this.api.saveActivity({
      ActivityId: f.id, Title: f.title.trim(), Description: f.description.trim() || null, ActivityType: f.type, StartDate: f.start,
      EndDate: f.end || null, StartTime: f.time || null, Venue: f.venue.trim() || null, ClassId: f.classId ? Number(f.classId) : null
    }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Activity saved.'); this.actForm.set(null); this.loadActivities(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected async deleteAct(a: ActivityRow): Promise<void> {
    const c = await this.confirm.ask({ title: 'Delete activity?', message: `“${a.title}” will be removed. Messages already sent are not recalled.`, confirmText: 'Delete', danger: true });
    if (!c.ok) return;
    this.api.deleteActivity(a.activity_id).subscribe((r) => { if (r.isSuccess) { this.notify.success('Deleted.'); this.loadActivities(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); });
  }

  protected async notifyAct(a: ActivityRow): Promise<void> {
    const again = !!a.notified_at;
    const c = await this.confirm.ask({
      title: again ? 'Send this activity again?' : 'Send on WhatsApp?',
      message: `“${a.title}” will be sent to the guardians of ${a.class_name ?? 'all students'}.${again ? `\nIt was already sent to ${a.notified_count} guardians.` : ''}`,
      confirmText: again ? 'Send again' : 'Send to guardians'
    });
    if (!c.ok) return;
    this.busy.set(true);
    this.api.notifyActivity(a.activity_id, again).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess && r.data) { this.result.set({ title: a.title, summary: r.data }); this.loadActivities(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  // ================= announcement =================
  protected onAnnClass(): void {
    this.annSection = null; this.sections.set([]);
    if (this.annClass) this.academic.listSections(Number(this.annClass)).subscribe((s) => this.sections.set(s));
  }

  protected annError(): string | null {
    const t = this.annText().trim();
    if (!t) return 'Write the message to send.';
    if (t.length > 1000) return 'Message is too long (max 1000 characters).';
    return null;
  }

  protected async sendAnn(): Promise<void> {
    this.annTouched.set(true);
    if (this.annError()) return;
    const cls = this.classes().find((c) => c.class_id === Number(this.annClass));
    const c = await this.confirm.ask({ title: 'Send announcement?', message: `This message goes to the guardians of ${cls?.name ?? 'the whole school'}.`, confirmText: 'Send' });
    if (!c.ok) return;
    this.busy.set(true);
    this.api.announce(this.annText().trim(), this.annClass ? Number(this.annClass) : null, this.annSection ? Number(this.annSection) : null).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess && r.data) { this.result.set({ title: 'Announcement', summary: r.data }); this.annText.set(''); this.annTouched.set(false); } else this.notify.error(r.resultCodeDescription ?? 'Failed.');
      },
      error: () => this.busy.set(false)
    });
  }

  // ================= log =================
  protected loadLog(page: number): void {
    this.lf.page = page;
    this.api.outbox({ ...this.lf, pageSize: 12 }).subscribe((l) => this.log.set(l));
  }

  protected resetLog(): void { this.lf = { category: '', status: '', search: '', page: 1 }; this.loadLog(1); }

  protected markSent(m: OutboxRow): void {
    this.api.markOutbox(m.outbox_id, 'Sent').subscribe((r) => { if (r.isSuccess) this.loadLog(this.lf.page); });
  }

  protected retry(m: OutboxRow): void {
    this.api.retryOutbox(m.outbox_id).subscribe((r) => { if (r.isSuccess) { this.notify.success('Message sent.'); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); this.loadLog(this.lf.page); });
  }
}
