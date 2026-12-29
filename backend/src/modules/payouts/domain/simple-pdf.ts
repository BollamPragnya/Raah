/**
 * A very small PDF writer for plain tabular documents (partner statements): A4 pages, the two built-in Helvetica
 * fonts, text only. No dependencies and no browser, so it works wherever the API runs and its output is the same
 * bytes every time for the same input.
 */

export interface PdfRun {
  text: string;
  /** Distance from the left edge in points; for `align: 'right'` the distance of the right edge. */
  x: number;
  align?: 'left' | 'right';
  size?: number;
  bold?: boolean;
}

export interface PdfLine {
  runs: PdfRun[];
  /** Vertical space this line takes, in points (default: its largest font size + 4). */
  height?: number;
  /** A rule drawn under the line. */
  rule?: boolean;
}

export const PAGE = { width: 595, height: 842, margin: 48 } as const;

// Helvetica advance widths (1000 units per em) for ASCII 32..126, from the standard AFM file.
const HELVETICA = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];

/** The built-in fonts only cover Latin text: accents are dropped and anything else becomes "?". */
export function pdfSafe(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/₹/g, 'Rs.')
    .replace(/[^\x20-\x7e]/g, '?');
}

export function textWidth(text: string, size: number): number {
  let w = 0;
  for (const ch of pdfSafe(text)) w += HELVETICA[ch.charCodeAt(0) - 32] ?? 556;
  return (w * size) / 1000;
}

const esc = (s: string): string => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

/** Shortens text to fit `maxWidth` points, ending with "..." when it had to be cut. */
export function fit(text: string, size: number, maxWidth: number): string {
  const t = pdfSafe(text);
  if (textWidth(t, size) <= maxWidth) return t;
  let out = t;
  while (out.length > 1 && textWidth(`${out}...`, size) > maxWidth) out = out.slice(0, -1);
  return `${out}...`;
}

/** Lays the lines out top to bottom, starting a new page when one is full, and returns the PDF file. */
export function renderPdf(lines: PdfLine[], opts: { title: string; footer?: string }): Buffer {
  const pages: string[][] = [[]];
  let y = PAGE.height - PAGE.margin;
  const bottom = PAGE.margin + 18;

  for (const line of lines) {
    const biggest = Math.max(10, ...line.runs.map((r) => r.size ?? 10));
    const height = line.height ?? biggest + 4;
    if (y - height < bottom) {
      pages.push([]);
      y = PAGE.height - PAGE.margin;
    }
    const page = pages[pages.length - 1]!;
    for (const r of line.runs) {
      const size = r.size ?? 10;
      const x = r.align === 'right' ? r.x - textWidth(r.text, size) : r.x;
      page.push(`BT /${r.bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${(y - size).toFixed(2)} Td (${esc(pdfSafe(r.text))}) Tj ET`);
    }
    if (line.rule) page.push(`0.6 w ${PAGE.margin} ${(y - height + 1).toFixed(2)} m ${PAGE.width - PAGE.margin} ${(y - height + 1).toFixed(2)} l S`);
    y -= height;
  }

  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  add('<< /Type /Catalog /Pages 2 0 R >>'); // 1
  add(''); // 2 (filled once the page ids are known)
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); // 3
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'); // 4
  const pageIds: number[] = [];
  pages.forEach((ops, i) => {
    const footer = `BT /F1 8 Tf ${PAGE.margin} ${PAGE.margin - 10} Td (${esc(pdfSafe(`${opts.footer ?? ''}${opts.footer ? '   ' : ''}Page ${i + 1} of ${pages.length}`))}) Tj ET`;
    const stream = [...ops, footer].join('\n');
    const contentId = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`));
  });
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const info = add(`<< /Title (${esc(pdfSafe(opts.title))}) /Producer (Raah) /CreationDate (D:20000101000000Z) >>`);

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
