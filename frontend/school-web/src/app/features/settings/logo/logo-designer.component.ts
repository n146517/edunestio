import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { ModalComponent } from '../../../shared/ui/modal.component';
import {
  buildLogoSvg, designFromTemplate, initialsOf, LOGO_FONTS, LOGO_ICONS, LOGO_SHAPES, LOGO_TEMPLATES, LogoDesign, svgDataUrl, svgToPng
} from './logo-svg';

const COLOR_SWATCHES = ['#14532d', '#166534', '#1e3a5f', '#1d4ed8', '#7c3aed', '#7f1d1d', '#b91c1c', '#c2410c', '#111827', '#ffffff', '#facc15', '#d4a017'];
const DRAFT_KEY = 'edunestio.logo-draft';

/**
 * Logo maker for the school admin: pick a template, then change shape, colours, icon, initials,
 * name and motto with a live preview. "Use this logo" turns it into a PNG and hands it back.
 * The last design is kept in this browser so it can be tweaked later.
 */
@Component({
  selector: 'app-logo-designer',
  imports: [FormsModule, ModalComponent],
  template: `
    <app-modal title="Design your school logo" subtitle="Start from a template, then change anything. The preview updates as you type." size="xl" (closed)="closed.emit()">
      <div class="ld">
        <div class="ld__preview">
          <div class="ld__canvas"><img [src]="previewUrl()" alt="Logo preview" width="260" height="260" /></div>
          <div class="ld__sizes" aria-label="How it looks small">
            <img [src]="previewUrl()" alt="" width="64" height="64" />
            <img [src]="previewUrl()" alt="" width="40" height="40" />
            <span class="ld__hdr"><img [src]="previewUrl()" alt="" width="28" height="28" /> {{ schoolName() }}</span>
          </div>
          <p class="muted ld__note">Saved as a 400 × 400 PNG with a transparent background.</p>
        </div>

        <div class="ld__form">
          <h4>Templates</h4>
          <div class="ld__tpls">
            @for (t of templates; track t.key) {
              <button type="button" class="ld__tpl" (click)="applyTemplate(t.key)" [title]="t.label">
                <img [src]="templateUrl(t.key)" alt="" width="56" height="56" /><small>{{ t.label }}</small>
              </button>
            }
          </div>

          <div class="ld__grid">
            <label>Initials (up to 4)
              <input type="text" maxlength="4" [ngModel]="d().initials" (ngModelChange)="patch({ initials: $event.toUpperCase() })" />
            </label>
            <label>Font
              <select [ngModel]="d().font" (ngModelChange)="patch({ font: $event })">
                @for (f of fonts; track f.key) { <option [value]="f.key">{{ f.label }}</option> }
              </select>
            </label>
            <label class="span2">School name (top)
              <input type="text" maxlength="40" [ngModel]="d().topText" (ngModelChange)="patch({ topText: $event })" placeholder="Leave empty to hide" />
            </label>
            <label class="span2">Motto or year (bottom)
              <input type="text" maxlength="30" [ngModel]="d().bottomText" (ngModelChange)="patch({ bottomText: $event })" placeholder="e.g. EST. 1998 or LEARN · LEAD · SERVE" />
            </label>
            <label>Shape
              <select [ngModel]="d().shape" (ngModelChange)="patch({ shape: $event })">
                @for (s of shapes; track s.key) { <option [value]="s.key">{{ s.label }}</option> }
              </select>
            </label>
            <label>Icon
              <select [ngModel]="d().icon" (ngModelChange)="patch({ icon: $event })">
                @for (i of icons; track i.key) { <option [value]="i.key">{{ i.label }}</option> }
              </select>
            </label>
            @if (d().shape === 'circle') {
              <label class="ld__check span2"><input type="checkbox" [ngModel]="d().ring" (ngModelChange)="patch({ ring: $event })" /> Write the name and motto around a ring (seal style)</label>
            }
          </div>

          <h4>Colours</h4>
          <div class="ld__colors">
            @for (c of colorFields; track c.key) {
              <div class="ld__color">
                <span>{{ c.label }}</span>
                <div class="ld__sw">
                  <input type="color" [ngModel]="d()[c.key]" (ngModelChange)="setColor(c.key, $event)" [attr.aria-label]="c.label" />
                  @for (s of swatches; track s) {
                    <button type="button" [style.background]="s" [class.on]="d()[c.key] === s" (click)="setColor(c.key, s)" [attr.aria-label]="c.label + ' ' + s"></button>
                  }
                </div>
              </div>
            }
          </div>
        </div>
      </div>
      <div footer>
        <button type="button" class="btn" (click)="download()" [disabled]="busy()">⬇ Download PNG</button>
        <button type="button" class="btn" (click)="closed.emit()">Cancel</button>
        <button type="button" class="btn btn--primary" (click)="use()" [disabled]="busy()">{{ busy() ? 'Saving…' : '✓ Use this logo' }}</button>
      </div>
    </app-modal>
  `,
  styles: `
    .ld { display: grid; grid-template-columns: 300px 1fr; gap: 1.4rem; @media (max-width: 860px) { grid-template-columns: 1fr; } }
    .ld__preview { display: flex; flex-direction: column; align-items: center; gap: .8rem; position: sticky; top: 0; align-self: start; }
    .ld__canvas { padding: 18px; border-radius: 18px; border: 1px solid #e4e7ec;
      background: repeating-conic-gradient(#f2f4f7 0% 25%, #fff 0% 50%) 50% / 20px 20px; }
    .ld__sizes { display: flex; align-items: center; gap: .8rem; flex-wrap: wrap; justify-content: center; }
    .ld__hdr { display: inline-flex; align-items: center; gap: .4rem; background: linear-gradient(100deg, #064e3b, #0f766e); color: #fff; font-weight: 650; font-size: .8rem; padding: .3rem .8rem .3rem .35rem; border-radius: 999px; }
    .ld__hdr img { background: #fff; border-radius: 6px; padding: 1px; }
    .ld__note { font-size: .76rem; text-align: center; margin: 0; }
    .ld__form h4 { margin: .2rem 0 .5rem; font-size: .8rem; text-transform: uppercase; letter-spacing: .05em; color: #475467; }
    .ld__tpls { display: flex; gap: .5rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .ld__tpl { display: flex; flex-direction: column; align-items: center; gap: .2rem; border: 1px solid #e4e7ec; background: #fff; border-radius: 12px; padding: .4rem; cursor: pointer; font: inherit;
      &:hover { border-color: #16a34a; } small { font-size: .7rem; color: #475467; font-weight: 600; } }
    .ld__grid { display: grid; grid-template-columns: 1fr 1fr; gap: .7rem; margin-bottom: 1rem;
      label { display: flex; flex-direction: column; gap: .25rem; font-size: .74rem; font-weight: 700; color: #475467; }
      .span2 { grid-column: span 2; } }
    .ld__check { flex-direction: row !important; align-items: center; gap: .45rem !important; font-weight: 600 !important; }
    .ld__colors { display: grid; gap: .6rem; }
    .ld__color { display: grid; grid-template-columns: 110px 1fr; align-items: center; gap: .5rem; font-size: .78rem; font-weight: 700; color: #475467; }
    .ld__sw { display: flex; flex-wrap: wrap; gap: .3rem; align-items: center;
      input[type='color'] { width: 34px; height: 26px; padding: 0; border: 1px solid #d0d5dd; border-radius: 6px; background: #fff; cursor: pointer; }
      button { width: 20px; height: 20px; border-radius: 50%; border: 1px solid #d0d5dd; cursor: pointer; padding: 0; &.on { outline: 2px solid #16a34a; outline-offset: 1px; } } }
  `
})
export class LogoDesignerComponent implements OnInit {
  private readonly sanitizer = inject(DomSanitizer);

  readonly schoolName = input<string>('School');
  /** Busy flag from the parent while it saves. */
  readonly busy = input<boolean>(false);
  /** PNG data URL of the finished logo. */
  readonly saved = output<string>();
  readonly closed = output<void>();

  protected readonly templates = LOGO_TEMPLATES;
  protected readonly shapes = LOGO_SHAPES;
  protected readonly icons = LOGO_ICONS;
  protected readonly fonts = LOGO_FONTS;
  protected readonly swatches = COLOR_SWATCHES;
  protected readonly colorFields: { key: 'bg' | 'bg2' | 'accent' | 'fg'; label: string }[] = [
    { key: 'bg', label: 'Background' }, { key: 'bg2', label: 'Gradient to' }, { key: 'accent', label: 'Border / ring' }, { key: 'fg', label: 'Text & icon' }
  ];

  protected readonly d = signal<LogoDesign>(designFromTemplate('seal', 'School'));
  protected readonly previewUrl = computed<SafeUrl>(() => this.safe(buildLogoSvg(this.d())));
  private readonly tplCache = new Map<string, SafeUrl>();

  ngOnInit(): void {
    const name = this.schoolName();
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as LogoDesign | null;
      if (saved && typeof saved.shape === 'string') { this.d.set({ ...designFromTemplate('seal', name), ...saved }); return; }
    } catch { /* ignore a broken draft */ }
    this.d.set(designFromTemplate('seal', name));
  }

  /** Our own SVG (user text is escaped in buildLogoSvg), so it is safe to show as an image. */
  private safe(svg: string): SafeUrl { return this.sanitizer.bypassSecurityTrustUrl(svgDataUrl(svg)); }

  protected templateUrl(key: string): SafeUrl {
    let u = this.tplCache.get(key);
    if (!u) { u = this.safe(buildLogoSvg(designFromTemplate(key, this.schoolName()))); this.tplCache.set(key, u); }
    return u;
  }

  protected applyTemplate(key: string): void {
    const cur = this.d();
    // Keep what the admin typed for initials and name; take the look from the template.
    const t = designFromTemplate(key, this.schoolName());
    this.d.set({ ...t, initials: cur.initials || initialsOf(this.schoolName()), topText: cur.topText || t.topText });
  }

  protected patch(p: Partial<LogoDesign>): void { this.d.update((cur) => ({ ...cur, ...p })); }

  protected setColor(key: 'bg' | 'bg2' | 'accent' | 'fg', value: string): void {
    // Changing the background without touching the gradient keeps a flat colour.
    const cur = this.d();
    this.patch(key === 'bg' && cur.bg2 === cur.bg ? { bg: value, bg2: value } : { [key]: value } as Partial<LogoDesign>);
  }

  protected use(): void {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(this.d()));
    svgToPng(buildLogoSvg(this.d())).then((png) => this.saved.emit(png)).catch(() => alert('Could not create the logo image. Please try again.'));
  }

  protected download(): void {
    svgToPng(buildLogoSvg(this.d()), 1000).then((png) => {
      const a = document.createElement('a');
      a.href = png; a.download = 'school-logo.png'; a.click();
    }).catch(() => alert('Could not create the logo image. Please try again.'));
  }
}
