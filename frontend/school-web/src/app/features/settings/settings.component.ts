import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SettingsService } from './data/settings.service';
import { DocumentService } from '../../core/services/document.service';
import { AuthStore } from '../../core/auth/auth.store';
import { NotificationService } from '../../core/services/notification.service';
import { TenantSettings } from '../../core/models/api.models';
import { BrandingStore } from '../../core/services/branding.store';
import { shrinkLogo } from '../../shared/util/photo';
import { LogoDesignerComponent } from './logo/logo-designer.component';
import { DocFormat, DocType } from '../../core/models/ops.models';

type LoadState = 'loading' | 'success' | 'error';

interface FormatInfo { key: DocFormat; label: string; desc: string; }

const FORMATS: FormatInfo[] = [
  { key: 'classic', label: 'Classic', desc: 'Boxed header, full table grid. Looks like a traditional printed receipt.' },
  { key: 'modern', label: 'Modern', desc: 'Coloured header band, striped rows and a clear total box.' },
  { key: 'compact', label: 'Compact', desc: 'A5 size, small type. Saves paper and is easy to read on a phone.' },
  { key: 'elegant', label: 'Elegant', desc: 'Navy and gold with ruled lines and a framed page.' },
  { key: 'minimal', label: 'Minimal', desc: 'Plain black and white with thin rules. Prints cleanly on any printer.' }
];

const DOC_LABELS: Record<DocType, string> = { receipt: 'Fee receipt', payslip: 'Salary slip', reportcard: 'Report card' };

/** School settings: attendance mode, school details printed on PDFs, and the PDF format for each document. */
@Component({
  selector: 'app-settings',
  imports: [FormsModule, LogoDesignerComponent],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss'
})
export class SettingsComponent {
  private readonly api = inject(SettingsService);
  private readonly docs = inject(DocumentService);
  private readonly notify = inject(NotificationService);
  private readonly store = inject(AuthStore);

  protected readonly state = signal<LoadState>('loading');
  protected readonly settings = signal<TenantSettings | null>(null);
  protected readonly saving = signal(false);
  protected readonly canManage = this.store.hasPermission('settings.manage');

  protected readonly formats = FORMATS;
  protected readonly docTypes: DocType[] = ['receipt', 'payslip', 'reportcard'];
  protected readonly docLabels = DOC_LABELS;
  protected readonly docType = signal<DocType>('receipt');
  protected readonly touched = signal(false);
  protected profile = { address: '', phone: '', email: '', footer: '' };

  protected readonly branding = inject(BrandingStore);
  protected readonly logoBusy = signal(false);

  constructor() { this.load(); }

  // ---------------- logo ----------------
  protected onLogoSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.canManage) return;
    shrinkLogo(file).then((dataUrl) => this.saveLogo(dataUrl)).catch((e: Error) => this.notify.error(e.message));
  }

  protected removeLogo(): void { this.saveLogo(null); }

  protected readonly designerOpen = signal(false);

  /** PNG from the logo designer; the designer closes once it is saved. */
  protected onDesigned(png: string): void { this.saveLogo(png, () => this.designerOpen.set(false)); }

  private saveLogo(dataUrl: string | null, onSaved?: () => void): void {
    this.logoBusy.set(true);
    this.branding.setLogo(dataUrl).subscribe({
      next: (r) => {
        this.logoBusy.set(false);
        if (r.isSuccess) { this.notify.success(dataUrl ? 'Logo saved. It now shows at the top of the portal.' : 'Logo removed.'); onSaved?.(); }
        else this.notify.error(r.resultCodeDescription ?? 'Could not save the logo.');
      },
      error: (e: { error?: { resultCodeDescription?: string } }) => { this.logoBusy.set(false); this.notify.error(e?.error?.resultCodeDescription ?? 'Could not save the logo.'); }
    });
  }

  private load(): void {
    this.state.set('loading');
    this.api.get().subscribe({
      next: (s) => {
        this.settings.set(s);
        this.profile = { address: s?.school_address ?? '', phone: s?.school_phone ?? '', email: s?.school_email ?? '', footer: s?.document_footer ?? '' };
        this.state.set('success');
      },
      error: () => this.state.set('error')
    });
  }

  protected setMode(mode: 'Daily' | 'Subject'): void {
    const s = this.settings();
    if (!s || !this.canManage || this.saving() || s.attendance_mode === mode) return;
    this.saving.set(true);
    this.api.setAttendanceMode(mode).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.isSuccess) {
          this.settings.update((cur) => cur ? { ...cur, attendance_mode: mode } : cur);
          this.notify.success('Attendance mode updated.');
        } else {
          this.notify.error(res.resultCodeDescription ?? 'Could not update.');
        }
      },
      error: () => this.saving.set(false)
    });
  }

  // ---------------- school details ----------------
  protected profileErrors(): Record<string, string> {
    const e: Record<string, string> = {};
    const p = this.profile;
    if (p.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email.trim())) e['email'] = 'Enter a valid email address.';
    if (p.phone.trim() && !/^[0-9+\-\s()]{6,40}$/.test(p.phone.trim())) e['phone'] = 'Enter a valid phone number.';
    if (p.address.length > 300) e['address'] = 'Max 300 characters.';
    if (p.footer.length > 200) e['footer'] = 'Max 200 characters.';
    return e;
  }

  protected saveProfile(): void {
    this.touched.set(true);
    if (Object.keys(this.profileErrors()).length || !this.canManage) return;
    this.saving.set(true);
    const p = this.profile;
    this.api.save({ SchoolAddress: p.address.trim(), SchoolPhone: p.phone.trim(), SchoolEmail: p.email.trim(), DocumentFooter: p.footer.trim() }).subscribe({
      next: (r) => { this.saving.set(false); if (r.isSuccess) { this.notify.success('School details saved. They appear on every PDF and at the top of the portal.'); this.load(); this.branding.load(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.saving.set(false)
    });
  }

  // ---------------- document formats ----------------
  protected current(type: DocType): string {
    const s = this.settings();
    return (type === 'receipt' ? s?.receipt_format : type === 'payslip' ? s?.payslip_format : s?.reportcard_format) ?? 'modern';
  }

  protected useFormat(type: DocType, key: DocFormat): void {
    if (!this.canManage || this.saving() || this.current(type) === key) return;
    this.saving.set(true);
    const body = type === 'receipt' ? { ReceiptFormat: key } : type === 'payslip' ? { PayslipFormat: key } : { ReportcardFormat: key };
    this.api.save(body).subscribe({
      next: (r) => {
        this.saving.set(false);
        if (r.isSuccess) {
          this.settings.update((cur) => cur ? { ...cur, ...(type === 'receipt' ? { receipt_format: key } : type === 'payslip' ? { payslip_format: key } : { reportcard_format: key }) } : cur);
          this.notify.success(`${DOC_LABELS[type]} will now use the ${key} format.`);
        } else this.notify.error(r.resultCodeDescription ?? 'Failed.');
      },
      error: () => this.saving.set(false)
    });
  }

  protected preview(type: DocType, key: DocFormat): void {
    this.docs.pdf(`/settings/preview?type=${type}&format=${key}`, `${type}-${key}-preview.pdf`, true);
  }
}