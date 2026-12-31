import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { NotificationService } from '../../core/services/notification.service';
import { shrinkPhoto } from '../../shared/util/photo';
import {
  IdCardFormat, IdCardKind, IdCardLayout, IdCardOptions, IdCardService, IdCardStaff, IdCardStudent
} from './data/id-card.service';

/** One row of the people table (student or staff). */
interface Person { id: number; name: string; code: string; detail: string; hasPhoto: boolean; }

const PREFS_KEY = 'edunestio.idcards';

/**
 * Student and staff ID cards. The admin filters the list (class/section or staff position),
 * picks people (or prints everyone in the filter), chooses a card format and gets a printable PDF.
 * Missing photos can be added here; they are shrunk in the browser before upload.
 */
@Component({
  selector: 'app-id-cards',
  imports: [FormsModule],
  templateUrl: './id-cards.component.html',
  styles: `
    .formats { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: .7rem; }
    .fmt { position: relative; border: 2px solid #e4e7ec; border-radius: 14px; padding: .65rem; background: #fff; cursor: pointer; text-align: left; font: inherit; display: grid; gap: .45rem; }
    .fmt:hover { border-color: #a6f4c5; } .fmt.on { border-color: #16a34a; box-shadow: 0 0 0 3px rgba(22,163,74,.15); }
    .fmt b { font-size: .88rem; } .fmt small { color: #667085; font-size: .72rem; line-height: 1.3; }
    .mini { border: 1px solid #e4e7ec; border-radius: 6px; overflow: hidden; background: #fff; display: grid; margin: 0 auto; }
    .mini--landscape { width: 108px; height: 68px; grid-template-rows: 18px 1fr; }
    .mini--portrait { width: 56px; height: 88px; grid-template-rows: 20px 1fr; }
    .mini__ph { width: 18px; height: 22px; border-radius: 2px; margin: 6px; }
    .mini--portrait .mini__ph { margin: 6px auto; }
    .mini__ln { height: 3px; border-radius: 2px; background: #e4e7ec; margin: 3px 6px; }
    .fmt__pv { justify-self: start; }
    .opts { display: flex; flex-wrap: wrap; gap: .8rem; align-items: flex-end; margin-top: 1rem; }
    .opts label { display: flex; flex-direction: column; gap: .25rem; font-size: .72rem; font-weight: 700; color: #475467; text-transform: uppercase; letter-spacing: .04em; }
    .ph { display: inline-flex; align-items: center; gap: .35rem; }
    .ph__ok { color: #067647; font-weight: 800; font-size: .75rem; } .ph__no { color: #b54708; font-weight: 800; font-size: .75rem; }
    .bar { position: sticky; bottom: 0; z-index: 5; display: flex; gap: .6rem; flex-wrap: wrap; align-items: center; justify-content: space-between; background: #fff; border: 1px solid #e4e7ec; border-radius: 16px; padding: .7rem 1rem; box-shadow: 0 -8px 24px -16px rgba(16,24,40,.35); }
    .bar p { margin: 0; font-size: .85rem; color: #475467; }
    .warn { font-size: .8rem; color: #b54708; }
    .w { width: 36px; }
  `
})
export class IdCardsComponent {
  private readonly api = inject(IdCardService);
  private readonly notify = inject(NotificationService);

  protected readonly kind = signal<IdCardKind>('student');
  protected readonly formats = signal<IdCardFormat[]>([]);
  protected readonly options = signal<IdCardOptions>({ classes: [], positions: [] });
  protected readonly people = signal<Person[]>([]);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly selected = signal<Set<number>>(new Set());

  // filters
  protected classId: number | null = null;
  protected sectionId: number | null = null;
  protected positionId: number | null = null;
  protected search = '';

  // card options (remembered in this browser)
  protected format = 'classic';
  protected layout: IdCardLayout = 'sheet';
  protected validTill = '';
  protected signatureLabel = 'Principal';

  private photoTarget: Person | null = null;

  protected readonly sections = computed(() => this.options().classes.find((c) => c.class_id === this.classIdSig())?.sections ?? []);
  private readonly classIdSig = signal<number | null>(null);
  protected readonly selectedCount = computed(() => this.selected().size);
  protected readonly missingPhotos = computed(() => this.people().filter((p) => !p.hasPhoto).length);
  protected readonly allChecked = computed(() => this.people().length > 0 && this.people().every((p) => this.selected().has(p.id)));

  constructor() {
    this.restorePrefs();
    this.api.formats().subscribe({ next: (f) => { this.formats.set(f); if (!f.some((x) => x.key === this.format) && f.length) this.format = f[0].key; } });
    this.api.options().subscribe({ next: (o) => this.options.set(o) });
    this.load();
  }

  protected setKind(k: IdCardKind): void {
    if (this.kind() === k) return;
    this.kind.set(k);
    this.search = '';
    this.load();
  }

  protected onClassChange(): void {
    this.classIdSig.set(this.classId);
    this.sectionId = null;
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.selected.set(new Set());
    const done = (rows: Person[]) => { this.people.set(rows); this.loading.set(false); };
    const fail = () => { this.people.set([]); this.loading.set(false); this.notify.error('Could not load the list.'); };
    if (this.kind() === 'student') {
      this.api.students({ classId: this.classId, sectionId: this.sectionId, search: this.search.trim() }).subscribe({
        next: (r: IdCardStudent[]) => done(r.map((s) => ({
          id: s.student_id, name: s.full_name, code: s.admission_number,
          detail: [s.class_name, s.section_name].filter(Boolean).join(' - ') + (s.roll_number ? ` · Roll ${s.roll_number}` : ''),
          hasPhoto: s.has_photo
        }))),
        error: fail
      });
    } else {
      this.api.staff({ positionId: this.positionId, search: this.search.trim() }).subscribe({
        next: (r: IdCardStaff[]) => done(r.map((t) => ({
          id: t.teacher_id, name: t.full_name, code: t.employee_code, detail: t.designation ?? t.position_name ?? '', hasPhoto: t.has_photo
        }))),
        error: fail
      });
    }
  }

  protected toggle(id: number): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id); else next.add(id);
    this.selected.set(next);
  }

  protected toggleAll(): void {
    this.selected.set(this.allChecked() ? new Set() : new Set(this.people().map((p) => p.id)));
  }

  protected pickFormat(key: string): void { this.format = key; this.savePrefs(); }

  protected preview(f: IdCardFormat, ev: Event): void {
    ev.stopPropagation();
    this.openPdf(this.api.preview(this.kind(), f.key, 'card'), null);
  }

  /** onlySelected=false prints everyone matching the current filters (bulk). */
  protected print(onlySelected: boolean): void {
    if (this.busy()) return;
    const ids = onlySelected ? [...this.selected()] : null;
    if (onlySelected && !ids?.length) { this.notify.info('Tick at least one person, or use "Print all".'); return; }
    this.savePrefs();
    const staff = this.kind() === 'staff';
    this.openPdf(this.api.print({
      Kind: this.kind(), Ids: ids,
      ClassId: staff ? null : this.classId, SectionId: staff ? null : this.sectionId, PositionId: staff ? this.positionId : null,
      Search: this.search.trim() || null,
      Format: this.format, Layout: this.layout, ValidTill: this.validTill.trim() || null, SignatureLabel: this.signatureLabel.trim() || null
    }), `${staff ? 'Staff' : 'Student'}-ID-cards.pdf`);
  }

  /** Opens the PDF in a new tab (preview) or downloads it (fileName given). Shows the server's message on failure. */
  private openPdf(req: Observable<Blob>, fileName: string | null): void {
    this.busy.set(true);
    req.subscribe({
      next: (blob) => {
        this.busy.set(false);
        const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        if (!fileName) { window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60000); return; }
        const a = document.createElement('a');
        a.href = url; a.download = fileName; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        this.notify.success('ID cards are ready. Open the PDF and print it on A4 or on your ID card printer.');
      },
      error: (e: { error?: Blob }) => {
        this.busy.set(false);
        const fallback = 'Could not create the ID cards. Please try again.';
        if (e?.error instanceof Blob) {
          e.error.text().then((t) => {
            try { this.notify.error((JSON.parse(t) as { resultCodeDescription?: string }).resultCodeDescription ?? fallback); }
            catch { this.notify.error(fallback); }
          });
        } else this.notify.error(fallback);
      }
    });
  }

  // ---------------- photos ----------------
  protected choosePhoto(p: Person, input: HTMLInputElement): void {
    this.photoTarget = p;
    input.value = '';
    input.click();
  }

  protected onPhotoFile(ev: Event): void {
    const file = (ev.target as HTMLInputElement).files?.[0];
    const p = this.photoTarget;
    if (!file || !p) return;
    shrinkPhoto(file).then((dataUrl) => {
      this.api.setPhoto(this.kind(), p.id, dataUrl).subscribe({
        next: () => { this.people.update((list) => list.map((x) => (x.id === p.id ? { ...x, hasPhoto: true } : x))); this.notify.success(`Photo saved for ${p.name}.`); },
        error: (e: { error?: { resultCodeDescription?: string } }) => this.notify.error(e?.error?.resultCodeDescription ?? 'Could not save the photo.')
      });
    }).catch((e: Error) => this.notify.error(e.message));
  }

  protected removePhoto(p: Person): void {
    this.api.setPhoto(this.kind(), p.id, null).subscribe({
      next: () => this.people.update((list) => list.map((x) => (x.id === p.id ? { ...x, hasPhoto: false } : x))),
      error: () => this.notify.error('Could not remove the photo.')
    });
  }

  // ---------------- preferences ----------------
  private savePrefs(): void {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ format: this.format, layout: this.layout, validTill: this.validTill, signatureLabel: this.signatureLabel }));
  }

  private restorePrefs(): void {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as { format?: string; layout?: IdCardLayout; validTill?: string; signatureLabel?: string };
      if (p.format) this.format = p.format;
      if (p.layout === 'card' || p.layout === 'sheet') this.layout = p.layout;
      if (typeof p.validTill === 'string') this.validTill = p.validTill;
      if (typeof p.signatureLabel === 'string' && p.signatureLabel) this.signatureLabel = p.signatureLabel;
    } catch { /* ignore bad saved settings */ }
  }
}
