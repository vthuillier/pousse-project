// Petit moteur de mise en page PDF (A4) au-dessus de pdf-lib. Polices Nunito et Fredoka embarquées
// depuis public/fonts (fichiers woff issus de @fontsource, lus par fontkit) : aucun appel réseau externe.
import { PDFDocument, PDFFont, PDFImage, PDFPage, rgb, RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
export const MARGIN = 44;

export const COLORS = {
  ink: rgb(0x1e / 255, 0x22 / 255, 0x35 / 255),
  muted: rgb(0x5b / 255, 0x61 / 255, 0x78 / 255),
  line: rgb(0xdc / 255, 0xdf / 255, 0xea / 255),
  soft: rgb(0xf5 / 255, 0xf6 / 255, 0xfb / 255),
  health: rgb(0xe2 / 255, 0x54 / 255, 0x3f / 255),
  healthTint: rgb(0xfd / 255, 0xe7 / 255, 0xe3 / 255),
  healthOn: rgb(0x7a / 255, 0x2a / 255, 0x1d / 255),
  growth: rgb(0x13 / 255, 0x87 / 255, 0x7c / 255),
  reminderTint: rgb(0xff / 255, 0xf3 / 255, 0xd1 / 255),
  reminderOn: rgb(0x6b / 255, 0x4c / 255, 0x00 / 255),
  white: rgb(1, 1, 1),
};

const FONT_FILES = {
  regular: 'fonts/nunito-latin-400-normal.woff',
  bold: 'fonts/nunito-latin-700-normal.woff',
  extra: 'fonts/nunito-latin-800-normal.woff',
  heading: 'fonts/fredoka-latin-600-normal.woff',
} as const;

const fontCache = new Map<string, Promise<ArrayBuffer>>();

function loadFontBytes(path: string): Promise<ArrayBuffer> {
  let p = fontCache.get(path);
  if (!p) {
    p = fetch(new URL(path, document.baseURI).href).then((r) => {
      if (!r.ok) throw new Error(`Police introuvable : ${path}`);
      return r.arrayBuffer();
    });
    p.catch(() => fontCache.delete(path));
    fontCache.set(path, p);
  }
  return p;
}

export interface TextOptions {
  size?: number;
  font?: 'regular' | 'bold' | 'extra' | 'heading';
  color?: RGB;
  x?: number;
  maxWidth?: number;
  lineGap?: number;
  align?: 'left' | 'right';
}

export interface Column {
  label: string;
  width: number;
  align?: 'left' | 'right';
}

export class PdfWriter {
  readonly doc: PDFDocument;
  private fonts!: Record<keyof typeof FONT_FILES, PDFFont>;
  private charSets = new Map<PDFFont, Set<number>>();
  page!: PDFPage;
  y = 0;

  private constructor(doc: PDFDocument) {
    this.doc = doc;
  }

  static async create(title: string): Promise<PdfWriter> {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    doc.setTitle(title);
    doc.setCreator('Pousse');
    doc.setProducer('Pousse (pdf-lib)');
    const w = new PdfWriter(doc);
    const entries = await Promise.all(
      (Object.entries(FONT_FILES) as [keyof typeof FONT_FILES, string][]).map(async ([k, path]) => {
        const bytes = await loadFontBytes(path);
        return [k, await doc.embedFont(bytes, { subset: true })] as const;
      }),
    );
    w.fonts = Object.fromEntries(entries) as Record<keyof typeof FONT_FILES, PDFFont>;
    for (const f of Object.values(w.fonts)) w.charSets.set(f, new Set(f.getCharacterSet()));
    w.newPage();
    return w;
  }

  get contentWidth(): number {
    return PAGE_W - 2 * MARGIN;
  }

  newPage(): void {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN;
  }

  ensureSpace(height: number): void {
    if (this.y - height < MARGIN + 28) this.newPage();
  }

  /** Remplace les caractères que la police ne contient pas, pour ne jamais faire échouer la génération. */
  clean(text: string, font: PDFFont): string {
    const set = this.charSets.get(font)!;
    let out = '';
    for (const ch of text.replace(/\r/g, '').replace(/\t/g, ' ')) {
      const cp = ch.codePointAt(0)!;
      if (ch === '\n' || set.has(cp)) out += ch;
      else if (ch === '\u202f' || ch === '\u00a0') out += ' ';
      else if (ch === '→') out += '>';
      else out += '?';
    }
    return out;
  }

  private wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
    const lines: string[] = [];
    for (const paragraph of this.clean(text, font).split('\n')) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const attempt = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(attempt, size) <= maxWidth) {
          line = attempt;
        } else {
          if (line) lines.push(line);
          // Mot plus long que la ligne : coupe au caractère.
          let rest = word;
          while (font.widthOfTextAtSize(rest, size) > maxWidth) {
            let n = rest.length;
            while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > maxWidth) n--;
            lines.push(rest.slice(0, n));
            rest = rest.slice(n);
          }
          line = rest;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  /** Écrit un texte avec retour à la ligne ; avance le curseur. Renvoie la hauteur utilisée. */
  text(text: string, o: TextOptions = {}): number {
    const size = o.size ?? 10.5;
    const font = this.fonts[o.font ?? 'regular'];
    const x = o.x ?? MARGIN;
    const maxWidth = o.maxWidth ?? PAGE_W - MARGIN - x;
    const lineH = size * 1.35 + (o.lineGap ?? 0);
    const lines = this.wrap(text, font, size, maxWidth);
    const start = this.y;
    for (const line of lines) {
      this.ensureSpace(lineH);
      const w = font.widthOfTextAtSize(line, size);
      this.page.drawText(line, { x: o.align === 'right' ? x + maxWidth - w : x, y: this.y - size, size, font, color: o.color ?? COLORS.ink });
      this.y -= lineH;
    }
    return start - this.y;
  }

  measureLines(text: string, size: number, fontKey: keyof typeof FONT_FILES, maxWidth: number): number {
    return this.wrap(text, this.fonts[fontKey], size, maxWidth).length;
  }

  gap(h: number): void {
    this.y -= h;
  }

  rule(): void {
    this.ensureSpace(6);
    this.page.drawLine({ start: { x: MARGIN, y: this.y - 3 }, end: { x: PAGE_W - MARGIN, y: this.y - 3 }, thickness: 0.6, color: COLORS.line });
    this.y -= 8;
  }

  /** Titre de section. */
  section(title: string, color: RGB = COLORS.ink): void {
    this.ensureSpace(46);
    this.gap(10);
    this.text(title, { font: 'heading', size: 15, color });
    this.gap(2);
  }

  /** Bandeau coloré en haut de page (fiche d'urgence). */
  banner(kicker: string, title: string, color: RGB): void {
    const h = 58;
    this.ensureSpace(h);
    this.page.drawRectangle({ x: MARGIN, y: this.y - h, width: this.contentWidth, height: h, color });
    const kf = this.fonts.extra;
    this.page.drawText(this.clean(kicker.toUpperCase(), kf), { x: MARGIN + 16, y: this.y - 22, size: 9, font: kf, color: rgb(1, 0.91, 0.9) });
    const hf = this.fonts.heading;
    this.page.drawText(this.clean(title, hf), { x: MARGIN + 16, y: this.y - 44, size: 20, font: hf, color: COLORS.white });
    this.y -= h;
  }

  /** Encadré de texte (avertissement ou mention). */
  notice(text: string, bg: RGB, fg: RGB): void {
    const size = 10;
    const pad = 9;
    const lines = this.measureLines(text, size, 'bold', this.contentWidth - 2 * pad);
    const h = lines * size * 1.35 + 2 * pad;
    this.ensureSpace(h + 6);
    this.page.drawRectangle({ x: MARGIN, y: this.y - h, width: this.contentWidth, height: h, color: bg });
    const saved = this.y;
    this.y -= pad;
    this.text(text, { size, font: 'bold', color: fg, x: MARGIN + pad, maxWidth: this.contentWidth - 2 * pad });
    this.y = saved - h - 6;
  }

  /** Ligne « libellé : valeur » de la fiche d'urgence. */
  fieldRow(label: string, value: string): void {
    const labelW = 150;
    const size = 11;
    const valueW = this.contentWidth - labelW - 28;
    const lines = this.measureLines(value, size, 'extra', valueW);
    const h = Math.max(1, lines) * size * 1.35 + 14;
    this.ensureSpace(h);
    const top = this.y;
    this.y -= 7;
    this.text(label, { size: 10.5, font: 'bold', color: COLORS.muted, x: MARGIN + 14, maxWidth: labelW });
    this.y = top - 7;
    this.text(value, { size, font: 'extra', x: MARGIN + 14 + labelW + 14, maxWidth: valueW });
    this.y = top - h;
    this.page.drawLine({ start: { x: MARGIN + 14, y: this.y }, end: { x: PAGE_W - MARGIN - 14, y: this.y }, thickness: 0.5, color: COLORS.line });
  }

  /** Tableau simple ; l'en-tête est répété à chaque page. */
  table(columns: Column[], rows: string[][], opts: { size?: number } = {}): void {
    const size = opts.size ?? 9.5;
    const pad = 4;
    const total = columns.reduce((s, c) => s + c.width, 0);
    const scale = this.contentWidth / total;
    const widths = columns.map((c) => c.width * scale);
    const header = () => {
      this.ensureSpace(24);
      this.page.drawRectangle({ x: MARGIN, y: this.y - 18, width: this.contentWidth, height: 18, color: COLORS.soft });
      let x = MARGIN;
      columns.forEach((c, i) => {
        const saved = this.y;
        this.y -= 3;
        this.text(c.label, { size: 8.5, font: 'extra', color: COLORS.muted, x: x + pad, maxWidth: widths[i] - 2 * pad, align: c.align });
        this.y = saved;
        x += widths[i];
      });
      this.y -= 20;
    };
    header();
    for (const row of rows) {
      const lines = Math.max(...row.map((cell, i) => this.measureLines(cell, size, 'regular', widths[i] - 2 * pad)));
      const h = lines * size * 1.35 + 8;
      if (this.y - h < MARGIN + 28) {
        this.newPage();
        header();
      }
      const top = this.y;
      let x = MARGIN;
      row.forEach((cell, i) => {
        this.y = top - 4;
        this.text(cell, { size, x: x + pad, maxWidth: widths[i] - 2 * pad, align: columns[i].align });
        x += widths[i];
      });
      this.y = top - h;
      this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: PAGE_W - MARGIN, y: this.y }, thickness: 0.4, color: COLORS.line });
    }
    this.y -= 6;
  }

  async embedJpeg(bytes: Uint8Array): Promise<PDFImage> {
    return this.doc.embedJpg(bytes);
  }

  /** Grille de miniatures avec légende. */
  imageGrid(items: { image: PDFImage; caption: string }[], cols = 4, cell = 112): void {
    const gap = (this.contentWidth - cols * cell) / Math.max(1, cols - 1);
    for (let i = 0; i < items.length; i += cols) {
      const rowItems = items.slice(i, i + cols);
      const rowH = cell + 26;
      this.ensureSpace(rowH);
      rowItems.forEach((it, j) => {
        const x = MARGIN + j * (cell + gap);
        const ratio = Math.min(cell / it.image.width, cell / it.image.height);
        const w = it.image.width * ratio;
        const h = it.image.height * ratio;
        this.page.drawImage(it.image, { x: x + (cell - w) / 2, y: this.y - h, width: w, height: h });
        const saved = this.y;
        this.y = saved - cell - 3;
        this.text(it.caption, { size: 8, color: COLORS.muted, x, maxWidth: cell });
        this.y = saved;
      });
      this.y -= rowH;
    }
  }

  /** Pied de page sur toutes les pages, puis sérialise. */
  async finish(footer: string): Promise<Blob> {
    const pages = this.doc.getPages();
    const font = this.fonts.regular;
    const text = this.clean(footer, font);
    pages.forEach((p, i) => {
      p.drawLine({ start: { x: MARGIN, y: MARGIN - 4 }, end: { x: PAGE_W - MARGIN, y: MARGIN - 4 }, thickness: 0.5, color: COLORS.line });
      p.drawText(text, { x: MARGIN, y: MARGIN - 18, size: 8, font, color: COLORS.muted });
      const n = `${i + 1} / ${pages.length}`;
      p.drawText(n, { x: PAGE_W - MARGIN - font.widthOfTextAtSize(n, 8), y: MARGIN - 18, size: 8, font, color: COLORS.muted });
    });
    const bytes = await this.doc.save();
    return new Blob([bytes.slice().buffer], { type: 'application/pdf' });
  }
}
