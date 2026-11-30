import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { FeeService } from './data/fee.service';
import { AcademicService } from '../academic/data/academic.service';
import { AuthStore } from '../../core/auth/auth.store';
import { NotificationService } from '../../core/services/notification.service';
import { CollectionReport, FeeHead, SchoolClass, Section } from '../../core/models/api.models';
import {
  DefaulterRow, FeeOverview, FeeStructureRow, FeeStudentHit, Ledger, LedgerLine, PaymentPage, PaymentRow, Receipt, SendSummary
} from '../../core/models/school.models';
import { ModalComponent } from '../../shared/ui/modal.component';
import { ReceiptComponent } from './ui/receipt.component';
import { SendResultComponent } from '../communication/ui/send-result.component';
import { MoneyPipe, formatMoney } from '../../shared/ui/money.pipe';
import { ConfirmService } from '../../shared/ui/confirm.service';

type Tab = 'overview' | 'collect' | 'structure' | 'payments' | 'defaulters' | 'reports';

interface HeadForm { id: number | null; name: string; code: string; active: boolean; }
interface StructForm { id: number | null; headId: number | null; classId: number | null; amount: number | null; period: string; }
interface AssignForm { headId: number | null; amount: number | null; discount: number | null; due: string; note: string; }
interface EditForm { id: number; head: string; amount: number; paid: number; discount: number | null; due: string; note: string; }
interface PayForm { amount: number | null; mode: string; reference: string; }
interface GenForm { classId: number | null; sectionId: number | null; due: string; label: string; ids: Set<number>; }

const MODES = ['Cash', 'UPI', 'Card', 'Cheque', 'BankTransfer'];

@Component({
  selector: 'app-fees',
  imports: [FormsModule, DecimalPipe, DatePipe, ModalComponent, ReceiptComponent, SendResultComponent, MoneyPipe],
  templateUrl: './fees.component.html',
  styleUrl: './fees.component.scss'
})
export class FeesComponent {
  private readonly api = inject(FeeService);
  private readonly academic = inject(AcademicService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  protected readonly store = inject(AuthStore);

  protected readonly canManage = this.store.hasPermission('fee.manage');
  protected readonly canCollect = this.store.hasPermission('fee.collect');
  protected readonly canReverse = this.store.hasPermission('fee.reverse');
  protected readonly Math = Math;
  protected readonly modes = MODES;
  protected readonly periods = ['Annual', 'Term', 'Monthly', 'OneTime'];
  protected readonly today = new Date().toISOString().slice(0, 10);

  protected readonly tab = signal<Tab>('overview');
  protected readonly busy = signal(false);

  // shared reference data
  protected readonly heads = signal<FeeHead[]>([]);
  protected readonly structures = signal<FeeStructureRow[]>([]);
  protected readonly classes = signal<SchoolClass[]>([]);
  protected readonly sections = signal<Section[]>([]);

  // overview
  protected readonly overview = signal<FeeOverview | null>(null);
  protected readonly maxTrend = computed(() => Math.max(1, ...(this.overview()?.trend.map((t) => t.amount) ?? [1])));
  protected readonly maxClass = computed(() => Math.max(1, ...(this.overview()?.pending_by_class.map((t) => t.pending) ?? [1])));
  protected readonly modeList = computed(() => this.toModes(this.overview()?.by_mode));
  protected readonly ringDash = computed(() => {
    const r = Math.min(100, Math.max(0, this.overview()?.collection_rate ?? 0));
    const c = 2 * Math.PI * 52;
    return `${(c * r) / 100} ${c}`;
  });

  // collect
  protected readonly query = signal('');
  protected readonly hits = signal<FeeStudentHit[]>([]);
  protected readonly searching = signal(false);
  protected readonly selected = signal<{ id: number; hit?: FeeStudentHit } | null>(null);
  protected readonly ledger = signal<Ledger | null>(null);
  protected readonly picked = signal<Set<number>>(new Set());
  protected readonly pickedTotal = computed(() =>
    (this.ledger()?.items ?? []).filter((l) => this.picked().has(l.fee_assignment_id)).reduce((s, l) => s + l.balance, 0));
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  // modals
  protected readonly receipt = signal<Receipt | null>(null);
  protected readonly sendResult = signal<SendSummary | null>(null);
  protected readonly headForm = signal<HeadForm | null>(null);
  protected readonly structForm = signal<StructForm | null>(null);
  protected readonly assignForm = signal<AssignForm | null>(null);
  protected readonly editForm = signal<EditForm | null>(null);
  protected readonly payForm = signal<PayForm | null>(null);
  protected readonly genForm = signal<GenForm | null>(null);
  protected formTouched = signal(false);

  // payments
  protected readonly payPage = signal<PaymentPage | null>(null);
  protected pf = { search: '', mode: '', from: '', to: '', state: '', page: 1 };

  // defaulters
  protected readonly defaulters = signal<DefaulterRow[]>([]);
  protected readonly defClass = signal<number | null>(null);
  protected readonly defPicked = signal<Set<number>>(new Set());

  // reports
  protected readonly report = signal<CollectionReport | null>(null);
  protected repFrom = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toLocaleDateString('en-CA');
  protected repTo = new Date().toLocaleDateString('en-CA');

  constructor() {
    this.api.listHeads().subscribe((h) => this.heads.set(h));
    this.academic.listClasses().subscribe((c) => this.classes.set(c));
    this.loadOverview();
  }

  // ======================= navigation =======================
  protected setTab(t: Tab): void {
    this.tab.set(t);
    if (t === 'overview') this.loadOverview();
    if (t === 'collect' && this.hits().length === 0) this.search();
    if (t === 'structure') this.loadStructures();
    if (t === 'payments') this.loadPayments(1);
    if (t === 'defaulters') this.loadDefaulters();
    if (t === 'reports') this.loadReport();
  }

  protected loadOverview(): void { this.api.overview().subscribe((o) => this.overview.set(o)); }

  private toModes(m?: Record<string, number>): { mode: string; amt: number; pct: number }[] {
    const e = Object.entries(m ?? {});
    const total = e.reduce((s, [, v]) => s + Number(v), 0) || 1;
    return e.map(([mode, amt]) => ({ mode, amt: Number(amt), pct: Math.round((Number(amt) / total) * 100) })).sort((a, b) => b.amt - a.amt);
  }

  protected money(v: number | null | undefined): string { return formatMoney(v, this.ledger()?.currency_code ?? this.overview()?.currency_code); }
  protected initials(first: string, last?: string | null): string { return ((first?.[0] ?? '') + (last?.[0] ?? '')).toUpperCase(); }
  protected d10(v: string | null | undefined): string { return v ? v.slice(0, 10) : ''; }

  // ======================= collect =======================
  protected onQuery(v: string): void {
    this.query.set(v);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search(), 280);
  }

  protected search(): void {
    this.searching.set(true);
    this.api.searchStudents(this.query().trim()).subscribe({
      next: (h) => { this.hits.set(h); this.searching.set(false); },
      error: () => this.searching.set(false)
    });
  }

  protected select(hit: FeeStudentHit): void { this.selected.set({ id: hit.student_id, hit }); this.picked.set(new Set()); this.reloadLedger(); }

  protected openStudent(studentId: number): void {
    this.tab.set('collect');
    this.selected.set({ id: studentId });
    this.picked.set(new Set());
    this.reloadLedger();
    if (this.hits().length === 0) this.search();
  }

  protected reloadLedger(): void {
    const s = this.selected();
    if (!s) return;
    this.api.ledger(s.id).subscribe((l) => this.ledger.set(l));
  }

  protected closeStudent(): void { this.selected.set(null); this.ledger.set(null); this.picked.set(new Set()); }

  protected togglePick(l: LedgerLine): void {
    if (l.balance <= 0) return;
    const s = new Set(this.picked());
    if (s.has(l.fee_assignment_id)) s.delete(l.fee_assignment_id); else s.add(l.fee_assignment_id);
    this.picked.set(s);
  }

  protected openCount(l: Ledger): number { return l.items.filter((x) => x.balance > 0).length; }

  protected pickAll(): void {
    const open = (this.ledger()?.items ?? []).filter((l) => l.balance > 0).map((l) => l.fee_assignment_id);
    this.picked.set(this.picked().size === open.length ? new Set() : new Set(open));
  }

  // ---- record payment ----
  protected openPay(): void {
    const l = this.ledger();
    if (!l || l.balance <= 0) { this.notify.info('No fees are due for this student.'); return; }
    this.formTouched.set(false);
    this.payForm.set({ amount: this.picked().size ? this.pickedTotal() : l.balance, mode: 'Cash', reference: '' });
  }

  protected payMax(): number { return this.picked().size ? this.pickedTotal() : (this.ledger()?.balance ?? 0); }

  protected payErrors(f: PayForm): { amount?: string; reference?: string } {
    const e: { amount?: string; reference?: string } = {};
    const a = Number(f.amount);
    if (f.amount === null || (f.amount as unknown) === '' || !Number.isFinite(a) || a <= 0) e.amount = 'Enter an amount greater than 0.';
    else if (!/^\d+(\.\d{1,2})?$/.test(String(a))) e.amount = 'Use at most 2 decimal places.';
    else if (a > this.payMax() + 0.001) e.amount = `Cannot exceed ${this.money(this.payMax())} (amount due).`;
    if (f.mode !== 'Cash' && !f.reference.trim()) e.reference = 'Enter the reference / transaction / cheque number.';
    if (f.reference.length > 100) e.reference = 'Reference is too long (max 100).';
    return e;
  }

  protected submitPay(): void {
    const f = this.payForm(); const l = this.ledger(); const s = this.selected();
    if (!f || !l || !s) return;
    this.formTouched.set(true);
    if (Object.keys(this.payErrors(f)).length) return;

    let allocations: { FeeAssignmentId: number; Amount: number }[] | undefined;
    if (this.picked().size) {
      let remaining = Number(f.amount);
      allocations = [];
      for (const line of l.items.filter((x) => this.picked().has(x.fee_assignment_id))) {
        const take = Math.min(line.balance, remaining);
        if (take > 0) { allocations.push({ FeeAssignmentId: line.fee_assignment_id, Amount: Math.round(take * 100) / 100 }); remaining -= take; }
      }
    }
    this.busy.set(true);
    this.api.pay({ StudentId: s.id, Amount: Number(f.amount), Mode: f.mode, Reference: f.reference.trim() || null, Allocations: allocations }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (!r.isSuccess || !r.data) { this.notify.error(r.resultCodeDescription ?? 'Payment failed.'); return; }
        this.payForm.set(null);
        this.picked.set(new Set());
        this.notify.success(`Payment recorded. Receipt ${r.data.receipt_number}. The guardian is notified on WhatsApp.`);
        this.reloadLedger();
        this.search();
        this.showReceipt(r.data.payment_id);
      },
      error: () => this.busy.set(false)
    });
  }

  protected sendReceipt(id: number): void {
    this.busy.set(true);
    this.api.sendReceipt(id).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess && r.data) this.sendResult.set(r.data); else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected showReceipt(id: number): void { this.api.receipt(id).subscribe((r) => this.receipt.set(r)); }

  // ---- add / edit / delete demand ----
  protected openAssign(): void {
    this.formTouched.set(false);
    this.assignForm.set({ headId: null, amount: null, discount: 0, due: '', note: '' });
  }

  protected assignErrors(f: AssignForm): { head?: string; amount?: string; discount?: string } {
    const e: { head?: string; amount?: string; discount?: string } = {};
    if (!f.headId) e.head = 'Select a fee head.';
    if (!f.amount || Number(f.amount) <= 0) e.amount = 'Enter an amount greater than 0.';
    if (Number(f.discount ?? 0) < 0) e.discount = 'Discount cannot be negative.';
    else if (f.amount && Number(f.discount ?? 0) > Number(f.amount)) e.discount = 'Discount cannot be more than the amount.';
    return e;
  }

  protected submitAssign(): void {
    const f = this.assignForm(); const s = this.selected();
    if (!f || !s) return;
    this.formTouched.set(true);
    if (Object.keys(this.assignErrors(f)).length) return;
    this.busy.set(true);
    this.api.assign({ StudentId: s.id, FeeHeadId: f.headId!, Amount: Number(f.amount), Discount: Number(f.discount ?? 0), DueDate: f.due || null, Note: f.note.trim() || null }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess) { this.notify.success('Fee added.'); this.assignForm.set(null); this.reloadLedger(); this.search(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.');
      },
      error: () => this.busy.set(false)
    });
  }

  protected openEdit(l: LedgerLine): void {
    this.formTouched.set(false);
    this.editForm.set({ id: l.fee_assignment_id, head: l.fee_head_name, amount: l.amount, paid: l.paid, discount: l.discount, due: this.d10(l.due_date), note: l.note ?? '' });
  }

  protected editErrors(f: EditForm): { discount?: string } {
    const d = Number(f.discount ?? 0);
    if (d < 0) return { discount: 'Discount cannot be negative.' };
    if (f.amount - d < f.paid) return { discount: `Discount cannot exceed the unpaid amount (${this.money(f.amount - f.paid)}).` };
    return {};
  }

  protected submitEdit(waive = false): void {
    const f = this.editForm();
    if (!f) return;
    this.formTouched.set(true);
    if (!waive && Object.keys(this.editErrors(f)).length) return;
    this.busy.set(true);
    this.api.updateAssignment({ FeeAssignmentId: f.id, Discount: Number(f.discount ?? 0), DueDate: f.due || null, Note: f.note.trim() || null, Waive: waive }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess) { this.notify.success(waive ? 'Fee waived.' : 'Fee updated.'); this.editForm.set(null); this.reloadLedger(); this.search(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.');
      },
      error: () => this.busy.set(false)
    });
  }

  protected async waive(): Promise<void> {
    const f = this.editForm();
    if (!f) return;
    const c = await this.confirm.ask({ title: 'Waive this fee?', message: `The unpaid ${this.money(f.amount - f.paid)} for "${f.head}" will be waived. This changes the student's balance.`, confirmText: 'Waive fee', danger: true });
    if (c.ok) this.submitEdit(true);
  }

  protected async deleteLine(l: LedgerLine): Promise<void> {
    const c = await this.confirm.ask({ title: 'Delete this fee?', message: `Remove "${l.fee_head_name}" (${this.money(l.amount)}) from this student? Only unpaid fees can be deleted.`, confirmText: 'Delete', danger: true });
    if (!c.ok) return;
    this.api.deleteAssignment(l.fee_assignment_id).subscribe((r) => {
      if (r.isSuccess) { this.notify.success('Fee deleted.'); this.reloadLedger(); this.search(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.');
    });
  }

  // ---- WhatsApp reminders ----
  protected async remind(studentIds: number[], label: string): Promise<void> {
    if (!studentIds.length) { this.notify.info('Select at least one student.'); return; }
    const c = await this.confirm.ask({
      title: 'Send fee reminder on WhatsApp?',
      message: `A message with the amount due and a secure pay link will be prepared for the guardian of ${label}.`,
      confirmText: 'Send reminder'
    });
    if (!c.ok) return;
    this.busy.set(true);
    this.api.sendReminders(studentIds).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess && r.data) this.sendResult.set(r.data); else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  // ======================= structure =======================
  protected loadStructures(): void {
    this.api.listHeads().subscribe((h) => this.heads.set(h));
    this.api.listStructures().subscribe((s) => this.structures.set(s));
  }

  protected openHead(h?: FeeHead): void {
    this.formTouched.set(false);
    this.headForm.set({ id: h?.fee_head_id ?? null, name: h?.name ?? '', code: h?.code ?? '', active: h?.is_active ?? true });
  }

  protected headErrors(f: HeadForm): { name?: string; code?: string } {
    const e: { name?: string; code?: string } = {};
    if (!f.name.trim()) e.name = 'Name is required.'; else if (f.name.length > 120) e.name = 'Max 120 characters.';
    if (!f.code.trim()) e.code = 'Code is required.'; else if (!/^[A-Za-z0-9_-]{1,40}$/.test(f.code.trim())) e.code = 'Use letters, numbers, - or _ (max 40).';
    return e;
  }

  protected submitHead(): void {
    const f = this.headForm();
    if (!f) return;
    this.formTouched.set(true);
    if (Object.keys(this.headErrors(f)).length) return;
    this.busy.set(true);
    this.api.saveHead({ FeeHeadId: f.id, Name: f.name.trim(), Code: f.code.trim().toUpperCase(), IsActive: f.active }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Fee head saved.'); this.headForm.set(null); this.loadStructures(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected openStruct(s?: FeeStructureRow): void {
    this.formTouched.set(false);
    this.structForm.set({ id: s?.fee_structure_id ?? null, headId: s?.fee_head_id ?? null, classId: s?.class_id ?? null, amount: s?.amount ?? null, period: s?.period ?? 'Annual' });
  }

  protected structErrors(f: StructForm): { head?: string; amount?: string } {
    const e: { head?: string; amount?: string } = {};
    if (!f.headId) e.head = 'Select a fee head.';
    if (f.amount === null || Number(f.amount) < 0 || (f.amount as unknown) === '') e.amount = 'Enter an amount (0 or more).';
    return e;
  }

  protected submitStruct(): void {
    const f = this.structForm();
    if (!f) return;
    this.formTouched.set(true);
    if (Object.keys(this.structErrors(f)).length) return;
    this.busy.set(true);
    this.api.saveStructure({ FeeStructureId: f.id, FeeHeadId: f.headId!, ClassId: f.classId, Amount: Number(f.amount), Period: f.period }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Fee structure saved.'); this.structForm.set(null); this.loadStructures(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected async deleteStruct(s: FeeStructureRow): Promise<void> {
    const c = await this.confirm.ask({ title: 'Delete fee structure?', message: `Remove ${s.fee_head_name} (${s.class_name ?? 'All classes'}). Fees already assigned to students are not changed.`, confirmText: 'Delete', danger: true });
    if (!c.ok) return;
    this.api.deleteStructure(s.fee_structure_id).subscribe((r) => { if (r.isSuccess) { this.notify.success('Deleted.'); this.loadStructures(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); });
  }

  // ---- generate for class ----
  protected openGenerate(): void {
    this.formTouched.set(false);
    this.sections.set([]);
    this.genForm.set({ classId: null, sectionId: null, due: '', label: '', ids: new Set() });
  }

  protected onGenClass(f: GenForm): void {
    f.sectionId = null;
    f.ids = new Set(this.genStructures(f).map((s) => s.fee_structure_id));
    this.sections.set([]);
    if (f.classId) this.academic.listSections(Number(f.classId)).subscribe((s) => this.sections.set(s));
  }

  protected genStructures(f: GenForm): FeeStructureRow[] {
    const c = f.classId ? Number(f.classId) : null;
    return this.structures().filter((s) => c !== null && (s.class_id === null || s.class_id === c));
  }

  protected toggleGen(f: GenForm, id: number): void { if (f.ids.has(id)) f.ids.delete(id); else f.ids.add(id); }

  protected genErrors(f: GenForm): { cls?: string; ids?: string } {
    const e: { cls?: string; ids?: string } = {};
    if (!f.classId) e.cls = 'Select a class.';
    else if (f.ids.size === 0) e.ids = 'Select at least one fee to generate.';
    return e;
  }

  protected async submitGenerate(): Promise<void> {
    const f = this.genForm();
    if (!f) return;
    this.formTouched.set(true);
    if (Object.keys(this.genErrors(f)).length) return;
    const cls = this.classes().find((c) => c.class_id === Number(f.classId));
    const c = await this.confirm.ask({
      title: 'Generate fees for the class?',
      message: `${f.ids.size} fee(s) will be added for every active student in ${cls?.name ?? 'the class'}${f.label ? ' (' + f.label + ')' : ''}. Existing identical fees are skipped, so this is safe to repeat.`,
      confirmText: 'Generate'
    });
    if (!c.ok) return;
    this.busy.set(true);
    this.api.generate({ ClassId: Number(f.classId), SectionId: f.sectionId ? Number(f.sectionId) : null, DueDate: f.due || null, Label: f.label.trim() || null, FeeStructureIds: [...f.ids] }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess && r.data) {
          this.genForm.set(null);
          this.notify.success(`Created ${r.data.created} fee entries for ${r.data.students} students (${r.data.skipped} already existed).`);
        } else this.notify.error(r.resultCodeDescription ?? 'Failed.');
      },
      error: () => this.busy.set(false)
    });
  }

  // ======================= payments =======================
  protected loadPayments(page: number): void {
    this.pf.page = page;
    this.api.payments({ ...this.pf, pageSize: 12 }).subscribe((p) => this.payPage.set(p));
  }

  protected resetPaymentFilters(): void { this.pf = { search: '', mode: '', from: '', to: '', state: '', page: 1 }; this.loadPayments(1); }
  protected pages(p: PaymentPage | null): number { return p ? Math.max(1, Math.ceil(p.total / p.page_size)) : 1; }
  protected studentName(p: PaymentRow): string { return `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim(); }

  protected async reverse(p: PaymentRow): Promise<void> {
    const c = await this.confirm.ask({
      title: `Reverse receipt ${p.receipt_number}?`,
      message: `${this.money(p.amount)} will be taken off the student's paid amount and the fees become due again. This cannot be undone.`,
      confirmText: 'Reverse payment', danger: true, reasonLabel: 'Reason for reversal', reasonRequired: true
    });
    if (!c.ok) return;
    this.api.reverse(p.payment_id, c.reason).subscribe((r) => {
      if (r.isSuccess) { this.notify.success('Payment reversed.'); this.loadPayments(this.pf.page); this.loadOverview(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.');
    });
  }

  protected exportCsv(): void {
    this.api.payments({ ...this.pf, page: 1, pageSize: 100 }).subscribe((p) => {
      const rows = p?.items ?? [];
      if (!rows.length) { this.notify.info('Nothing to export.'); return; }
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = ['Receipt,Date,Student,Admission No,Class,Amount,Mode,Reference,Status',
        ...rows.map((r) => [r.receipt_number, r.paid_at.slice(0, 10), this.studentName(r), r.admission_number, r.class_name, r.amount, r.mode, r.reference, r.reversed ? 'Reversed' : 'Paid'].map(esc).join(','))].join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `payments-${this.today}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      if ((p?.total ?? 0) > rows.length) this.notify.info(`Exported the first ${rows.length} of ${p!.total}. Narrow the filters to export the rest.`);
    });
  }

  // ======================= defaulters =======================
  protected loadDefaulters(): void {
    this.defPicked.set(new Set());
    this.api.defaulters(this.defClass() ?? undefined).subscribe((d) => this.defaulters.set(d));
  }

  protected toggleDef(id: number): void {
    const s = new Set(this.defPicked());
    if (s.has(id)) s.delete(id); else s.add(id);
    this.defPicked.set(s);
  }

  protected toggleAllDef(): void {
    const all = this.defaulters().map((d) => d.student_id);
    this.defPicked.set(this.defPicked().size === all.length ? new Set() : new Set(all));
  }

  protected defTotal(): number { return this.defaulters().reduce((s, d) => s + d.balance, 0); }

  // ======================= reports =======================
  protected loadReport(): void {
    if (this.repFrom && this.repTo && this.repFrom > this.repTo) { this.notify.error('"From" date cannot be after "To" date.'); return; }
    this.api.collection(this.repFrom, this.repTo).subscribe((r) => this.report.set(r));
  }

  protected reportModes = computed(() => this.toModes(this.report()?.by_mode));
}
