/**
 * Builds a school logo as an SVG (400 x 400) from simple design choices, and turns it into a PNG.
 * Everything runs in the browser; the PNG is saved with the normal logo upload.
 */

export type LogoShape = 'circle' | 'shield' | 'rounded' | 'hexagon';
export type LogoIcon = 'none' | 'book' | 'cap' | 'torch' | 'star' | 'tree' | 'globe';
export type LogoFont = 'georgia' | 'times' | 'arial' | 'trebuchet' | 'verdana' | 'impact';

export interface LogoDesign {
  shape: LogoShape;
  /** Background colour; bg2 is the second gradient colour (same as bg = flat colour). */
  bg: string;
  bg2: string;
  /** Border and ring colour. */
  accent: string;
  /** Colour of the icon and the text. */
  fg: string;
  icon: LogoIcon;
  initials: string;
  /** School name: along the top ring (circle with ring) or as a line at the top. */
  topText: string;
  /** Motto or "EST. 1998": along the bottom ring or as a line at the bottom. */
  bottomText: string;
  font: LogoFont;
  /** Circle only: a ring band with the texts curved around it. */
  ring: boolean;
}

export const LOGO_SHAPES: { key: LogoShape; label: string }[] = [
  { key: 'circle', label: 'Circle' }, { key: 'shield', label: 'Shield' }, { key: 'rounded', label: 'Rounded square' }, { key: 'hexagon', label: 'Hexagon' }
];

export const LOGO_ICONS: { key: LogoIcon; label: string }[] = [
  { key: 'none', label: 'No icon' }, { key: 'book', label: 'Open book' }, { key: 'cap', label: 'Graduation cap' }, { key: 'torch', label: 'Torch' },
  { key: 'star', label: 'Star' }, { key: 'tree', label: 'Tree' }, { key: 'globe', label: 'Globe' }
];

export const LOGO_FONTS: { key: LogoFont; label: string; css: string }[] = [
  { key: 'georgia', label: 'Georgia (classic)', css: 'Georgia, serif' },
  { key: 'times', label: 'Times (formal)', css: "'Times New Roman', Times, serif" },
  { key: 'arial', label: 'Arial (clean)', css: 'Arial, Helvetica, sans-serif' },
  { key: 'trebuchet', label: 'Trebuchet (friendly)', css: "'Trebuchet MS', Arial, sans-serif" },
  { key: 'verdana', label: 'Verdana (wide)', css: 'Verdana, Geneva, sans-serif' },
  { key: 'impact', label: 'Impact (bold)', css: "Impact, 'Arial Black', sans-serif" }
];

/** Ready-made starting points. Initials and names are filled from the school name. */
export const LOGO_TEMPLATES: { key: string; label: string; design: Omit<LogoDesign, 'initials' | 'topText'> }[] = [
  { key: 'seal', label: 'Seal', design: { shape: 'circle', ring: true, bg: '#14532d', bg2: '#166534', accent: '#facc15', fg: '#ffffff', icon: 'torch', bottomText: 'EST. 2001', font: 'georgia' } },
  { key: 'crest', label: 'Crest', design: { shape: 'shield', ring: false, bg: '#1e3a5f', bg2: '#2c5282', accent: '#d4a017', fg: '#ffffff', icon: 'book', bottomText: 'KNOWLEDGE IS POWER', font: 'times' } },
  { key: 'modern', label: 'Modern', design: { shape: 'rounded', ring: false, bg: '#2563eb', bg2: '#7c3aed', accent: '#ffffff', fg: '#ffffff', icon: 'cap', bottomText: '', font: 'trebuchet' } },
  { key: 'royal', label: 'Royal', design: { shape: 'circle', ring: true, bg: '#7f1d1d', bg2: '#991b1b', accent: '#fbbf24', fg: '#fde68a', icon: 'star', bottomText: 'LEARN · LEAD · SERVE', font: 'times' } },
  { key: 'nature', label: 'Nature', design: { shape: 'hexagon', ring: false, bg: '#166534', bg2: '#22c55e', accent: '#bbf7d0', fg: '#ffffff', icon: 'tree', bottomText: '', font: 'verdana' } },
  { key: 'bold', label: 'Bold initials', design: { shape: 'circle', ring: false, bg: '#111827', bg2: '#111827', accent: '#f97316', fg: '#ffffff', icon: 'none', bottomText: '', font: 'impact' } }
];

const SKIP_WORDS = new Set(['of', 'the', 'and', '&', 'for', 'at', 'in']);

/** "Riverdale Demo School" -> "RDS" (up to 3 letters, small words skipped). */
export function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter((w) => w && !SKIP_WORDS.has(w.toLowerCase()));
  return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase() || 'S';
}

export function designFromTemplate(key: string, schoolName: string): LogoDesign {
  const t = LOGO_TEMPLATES.find((x) => x.key === key) ?? LOGO_TEMPLATES[0];
  return { ...t.design, initials: initialsOf(schoolName), topText: shortName(schoolName.toUpperCase(), 32) };
}

/** Cuts a long name at a word boundary so it still fits on the logo. */
export function shortName(name: string, max: number): string {
  const s = name.trim().replace(/\s+/g, ' ');
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const i = cut.lastIndexOf(' ');
  return (i > max * 0.5 ? cut.slice(0, i) : s.slice(0, max)).trim();
}

/** Usable width for a straight line of text at the top / bottom of each shape. */
const LINE_WIDTH: Record<LogoShape, { top: number; bottom: number; topY: number; bottomY: number }> = {
  circle: { top: 230, bottom: 230, topY: 84, bottomY: 330 },
  shield: { top: 270, bottom: 175, topY: 86, bottomY: 316 },
  rounded: { top: 300, bottom: 300, topY: 80, bottomY: 330 },
  hexagon: { top: 200, bottom: 200, topY: 104, bottomY: 300 }
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Only #rgb / #rrggbb colours reach the SVG. */
function color(c: string, fallback: string): string {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c) ? c : fallback;
}

function fontCss(f: LogoFont): string {
  return LOGO_FONTS.find((x) => x.key === f)?.css ?? LOGO_FONTS[0].css;
}

/** Outline of the shape (also used as the clip for the background). */
function shapePath(shape: LogoShape): string {
  switch (shape) {
    case 'shield': return '<path d="M200 10 L372 62 V190 C372 292 302 360 200 392 C98 360 28 292 28 190 V62 Z"/>';
    case 'rounded': return '<rect x="10" y="10" width="380" height="380" rx="72"/>';
    case 'hexagon': {
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 180) * (60 * i - 90);
        return `${(200 + 190 * Math.cos(a)).toFixed(1)},${(200 + 190 * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      return `<polygon points="${pts}"/>`;
    }
    default: return '<circle cx="200" cy="200" r="190"/>';
  }
}

/** Icon drawn in a 100 x 100 box. */
function iconSvg(icon: LogoIcon, fg: string, bg: string): string {
  switch (icon) {
    case 'book':
      return `<path fill="${fg}" d="M48 28 C36 20 20 18 6 22 V80 C20 76 36 78 48 86 Z"/><path fill="${fg}" d="M52 28 C64 20 80 18 94 22 V80 C80 76 64 78 52 86 Z"/>`
        + `<path fill="none" stroke="${bg}" stroke-width="2.5" d="M16 36 C26 34 36 36 42 40 M16 48 C26 46 36 48 42 52 M84 36 C74 34 64 36 58 40 M84 48 C74 46 64 48 58 52"/>`;
    case 'cap':
      return `<polygon fill="${fg}" points="50,14 96,34 50,54 4,34"/><path fill="${fg}" d="M24 44 V66 C24 78 76 78 76 66 V44 L50 56 Z"/>`
        + `<path fill="none" stroke="${fg}" stroke-width="3" d="M88 37 V64"/><circle fill="${fg}" cx="88" cy="68" r="5"/>`;
    case 'torch':
      return `<path fill="${fg}" d="M50 6 C64 22 68 34 60 46 C58 38 54 36 51 30 C49 38 41 40 43 50 C30 40 37 22 50 6 Z"/>`
        + `<path fill="${fg}" d="M32 52 H68 L61 64 H39 Z"/><path fill="${fg}" d="M43 66 H57 L53 96 H47 Z"/>`;
    case 'star': {
      const pts = Array.from({ length: 10 }, (_, i) => {
        const r = i % 2 === 0 ? 46 : 19, a = (Math.PI / 180) * (36 * i - 90);
        return `${(50 + r * Math.cos(a)).toFixed(1)},${(53 + r * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      return `<polygon fill="${fg}" points="${pts}"/>`;
    }
    case 'tree':
      return `<path fill="${fg}" d="M50 6 C74 6 88 26 82 46 C92 58 80 76 62 72 H38 C20 76 8 58 18 46 C12 26 26 6 50 6 Z"/><rect fill="${fg}" x="44" y="66" width="12" height="30" rx="3"/>`;
    case 'globe':
      return `<g fill="none" stroke="${fg}" stroke-width="5"><circle cx="50" cy="50" r="42"/><ellipse cx="50" cy="50" rx="18" ry="42"/>`
        + `<path d="M8 50 H92 M15 28 C35 34 65 34 85 28 M15 72 C35 66 65 66 85 72"/></g>`;
    default: return '';
  }
}

/** Font size so a line of text fits the given width (rough average glyph width). */
function fit(text: string, width: number, max: number, perChar = 0.78): number {
  return Math.max(12, Math.min(max, width / Math.max(1, text.length * perChar)));
}

export function buildLogoSvg(d: LogoDesign): string {
  const bg = color(d.bg, '#14532d'), bg2 = color(d.bg2, bg), accent = color(d.accent, '#facc15'), fg = color(d.fg, '#ffffff');
  const font = fontCss(d.font);
  const shape = shapePath(d.shape);
  const ring = d.ring && d.shape === 'circle';
  const initials = d.initials.trim().slice(0, 4);
  const top = d.topText.trim().slice(0, 40), bottom = d.bottomText.trim().slice(0, 30);
  const hasIcon = d.icon !== 'none';
  const parts: string[] = [];

  parts.push(`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${bg2}"/></linearGradient>`
    + `<path id="arcTop" d="M 34 200 A 166 166 0 0 1 366 200"/><path id="arcBottom" d="M 34 200 A 166 166 0 0 0 366 200"/></defs>`);
  parts.push(`<g fill="url(#g)" stroke="${accent}" stroke-width="10">${shape}</g>`);

  // Inner area for icon + initials: [cy, available height]
  let iconY: number, iconSize: number, textY: number, textMax: number;
  if (ring) {
    parts.push(`<circle cx="200" cy="200" r="140" fill="none" stroke="${accent}" stroke-width="4"/>`);
    if (top) parts.push(`<text font-family="${esc(font)}" font-weight="700" fill="${fg}" font-size="${fit(top, 420, 30).toFixed(1)}" letter-spacing="2" dominant-baseline="middle" text-anchor="middle"><textPath href="#arcTop" startOffset="50%">${esc(top)}</textPath></text>`);
    if (bottom) parts.push(`<text font-family="${esc(font)}" font-weight="700" fill="${fg}" font-size="${fit(bottom, 320, 24).toFixed(1)}" letter-spacing="2" dominant-baseline="middle" text-anchor="middle"><textPath href="#arcBottom" startOffset="50%">${esc(bottom)}</textPath></text>`);
    if (!bottom) parts.push(`<circle cx="200" cy="366" r="6" fill="${accent}"/>`);
    iconY = hasIcon ? 150 : 0; iconSize = 96; textY = hasIcon ? 262 : 205; textMax = hasIcon ? 72 : 110;
  } else {
    const shieldOffset = d.shape === 'shield' ? -8 : 0;
    const lw = LINE_WIDTH[d.shape];
    if (top) parts.push(`<text x="200" y="${lw.topY}" font-family="${esc(font)}" font-weight="700" fill="${fg}" font-size="${fit(top, lw.top, 26).toFixed(1)}" letter-spacing="1.5" text-anchor="middle" dominant-baseline="middle">${esc(top)}</text>`);
    if (bottom) parts.push(`<text x="200" y="${lw.bottomY}" font-family="${esc(font)}" font-weight="700" fill="${fg}" font-size="${fit(bottom, lw.bottom, 24).toFixed(1)}" letter-spacing="1.5" text-anchor="middle" dominant-baseline="middle">${esc(bottom)}</text>`);
    const hex = d.shape === 'hexagon';
    iconY = hasIcon ? (top ? (hex ? 168 : 160) : 140) + shieldOffset : 0; iconSize = hex ? 96 : 110;
    textY = hasIcon ? (bottom ? (hex ? 252 : 262) : 280) + shieldOffset : (top || bottom ? 210 : 205) + shieldOffset;
    textMax = hasIcon ? 80 : 130;
  }

  if (hasIcon) {
    const s = iconSize / 100;
    parts.push(`<g transform="translate(${200 - iconSize / 2} ${iconY - iconSize / 2}) scale(${s})">${iconSvg(d.icon, fg, bg)}</g>`);
  }
  if (initials) {
    const size = Math.min(textMax, fit(initials, ring ? 200 : d.shape === 'hexagon' ? 210 : 240, textMax, 0.72));
    parts.push(`<text x="200" y="${textY}" font-family="${esc(font)}" font-weight="700" fill="${fg}" font-size="${size.toFixed(1)}" letter-spacing="3" text-anchor="middle" dominant-baseline="middle">${esc(initials)}</text>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">${parts.join('')}</svg>`;
}

export function svgDataUrl(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/** Draws the SVG on a transparent canvas and returns a PNG data URL (size x size). */
export function svgToPng(svg: string, size = 400): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const ctx = c.getContext('2d');
      if (!ctx) { reject(new Error('Could not draw the logo.')); return; }
      ctx.drawImage(img, 0, 0, size, size);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Could not draw the logo.'));
    img.src = svgDataUrl(svg);
  });
}
