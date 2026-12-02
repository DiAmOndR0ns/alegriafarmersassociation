import { downloadBlobFile } from './htmlEscape';

export type PdfOrientation = 'portrait' | 'landscape';

export type PdfBlock =
  | { kind: 'pageBreak' }
  | { kind: 'header'; lines: string[]; title?: string }
  | { kind: 'heading'; text: string; level?: 1 | 2 | 3 }
  | { kind: 'paragraph'; text: string; italic?: boolean; bold?: boolean; indent?: number; align?: 'left' | 'center' | 'right' }
  | { kind: 'metaBox'; lines: string[] }
  | { kind: 'list'; items: string[]; ordered?: boolean }
  | { kind: 'table'; headers: string[]; rows: string[][]; rightAlignCols?: number[] }
  | { kind: 'signatures'; entries: Array<{ role?: string; name: string; title?: string }> };

export interface PdfDocSpec {
  title: string;
  orientation?: PdfOrientation;
  blocks: PdfBlock[];
}

const PAGE_DIMS: Record<PdfOrientation, { width: number; height: number }> = {
  portrait: { width: 595.28, height: 841.89 }, // A4 portrait (pt)
  landscape: { width: 841.89, height: 595.28 }, // A4 landscape (pt)
};

// WinAnsi (CP1252) code map for common non-ASCII characters above 0xFF.
const WIN_ANSI_MAP: Record<number, number> = {
  0x20AC: 0x80, // €
  0x201A: 0x82, // ‚
  0x201E: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x2030: 0x89, // ‰
  0x2039: 0x8B, // ‹
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201C: 0x93, // “
  0x201D: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x2122: 0x99, // ™
  0x203A: 0x9B, // ›
};

export function sanitizePdfText(raw: string): string {
  return String(raw ?? '')
    .replace(/\u20B1/g, 'PHP ')
    .replace(/[\u2713\u2714\u2705]/g, '[OK]')
    .replace(/[\u26A0\u26A1]/g, '[!]')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/[\u2715\u2716\u00D7]/g, 'x')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function encodeWinAnsiPdfLiteral(text: string): string {
  const clean = sanitizePdfText(text);
  let out = '(';
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    let byte = 0x3F; // '?'
    if (code >= 0x20 && code <= 0x7E) {
      byte = code;
    } else if (code >= 0xA0 && code <= 0xFF) {
      byte = code;
    } else if (WIN_ANSI_MAP[code] !== undefined) {
      byte = WIN_ANSI_MAP[code];
    } else if (code === 0x0A || code === 0x09) {
      byte = 0x20;
    } else {
      continue;
    }

    if (byte === 0x28 || byte === 0x29 || byte === 0x5C) {
      out += '\\' + String.fromCharCode(byte);
    } else if (byte >= 0x20 && byte <= 0x7E) {
      out += String.fromCharCode(byte);
    } else {
      out += '\\' + byte.toString(8).padStart(3, '0');
    }
  }
  out += ')';
  return out;
}

function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  const clean = sanitizePdfText(text);
  let units = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if ('ilI.,;:\'!| '.includes(ch)) units += 0.28;
    else if ('fjr t()[]{}/-`'.includes(ch)) units += 0.34;
    else if ('mwMW@%'.includes(ch)) units += 0.84;
    else if (ch >= 'A' && ch <= 'Z') units += 0.67;
    else if (ch >= '0' && ch <= '9') units += 0.56;
    else units += 0.53;
  }
  return units * fontSize * (bold ? 1.05 : 1.0);
}

function wrapText(text: string, maxWidth: number, fontSize: number, bold = false): string[] {
  const paragraphs = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const clean = sanitizePdfText(para);
    if (!clean) {
      continue;
    }
    const words = clean.split(' ');
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (estimateTextWidth(candidate, fontSize, bold) <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = '';
        }
        if (estimateTextWidth(word, fontSize, bold) <= maxWidth) {
          current = word;
        } else {
          // Break very long tokens (e.g., long reference numbers or URLs) cleanly.
          let chunk = '';
          for (let i = 0; i < word.length; i++) {
            const next = chunk + word[i];
            if (estimateTextWidth(next, fontSize, bold) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = word[i];
            } else {
              chunk = next;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

function stringToAsciiBytes(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xFF;
  }
  return bytes;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

/**
 * Generates a real, multi-page PDF 1.4 binary document (`Uint8Array`) with
 * built-in Helvetica vector fonts, tables, section rules, and page numbers.
 * Zero external runtime dependencies.
 */
export function buildPdfBytes(doc: PdfDocSpec): Uint8Array {
  const orientation: PdfOrientation = doc.orientation || 'portrait';
  const { width: pageW, height: pageH } = PAGE_DIMS[orientation];
  const marginX = 40;
  const marginTop = 42;
  const marginBottom = 58;
  const contentW = pageW - marginX * 2;

  const pages: string[][] = [];
  let cmds: string[] = [];
  let cursorY = pageH - marginTop;

  const startNewPage = () => {
    if (cmds.length > 0) {
      pages.push(cmds);
    }
    cmds = [];
    cursorY = pageH - marginTop;
  };

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < marginBottom) {
      startNewPage();
    }
  };

  const setFillRgb = (r: number, g: number, b: number) => {
    cmds.push(`${fmt(r)} ${fmt(g)} ${fmt(b)} rg`);
  };

  const setStrokeRgb = (r: number, g: number, b: number) => {
    cmds.push(`${fmt(r)} ${fmt(g)} ${fmt(b)} RG`);
  };

  const drawText = (
    text: string,
    x: number,
    y: number,
    fontSize: number,
    font: 'F1' | 'F2' | 'F3' = 'F1',
    rgb: [number, number, number] = [0.1, 0.14, 0.11]
  ) => {
    setFillRgb(rgb[0], rgb[1], rgb[2]);
    cmds.push(`BT /${font} ${fmt(fontSize)} Tf 1 0 0 1 ${fmt(x)} ${fmt(y)} Tm ${encodeWinAnsiPdfLiteral(text)} Tj ET`);
  };

  const drawRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    fill?: [number, number, number],
    stroke?: [number, number, number],
    lineWidth = 0.6
  ) => {
    if (fill) setFillRgb(fill[0], fill[1], fill[2]);
    if (stroke) {
      setStrokeRgb(stroke[0], stroke[1], stroke[2]);
      cmds.push(`${fmt(lineWidth)} w`);
    }
    const op = fill && stroke ? 'B' : fill ? 'f' : 'S';
    cmds.push(`${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re ${op}`);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, rgb: [number, number, number], lineWidth = 0.8) => {
    setStrokeRgb(rgb[0], rgb[1], rgb[2]);
    cmds.push(`${fmt(lineWidth)} w ${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S`);
  };

  // Colors matching AFA brand palette (#1B4332 forest green)
  const FOREST: [number, number, number] = [0.106, 0.263, 0.196];
  const INK: [number, number, number] = [0.11, 0.15, 0.13];
  const MUTED: [number, number, number] = [0.34, 0.42, 0.37];
  const HEADER_BG: [number, number, number] = [0.902, 0.937, 0.914];
  const ZEBRA_BG: [number, number, number] = [0.976, 0.984, 0.976];
  const BOX_BG: [number, number, number] = [0.961, 0.973, 0.961];
  const BORDER: [number, number, number] = [0.76, 0.81, 0.78];

  const blocks = doc.blocks.length > 0
    ? doc.blocks
    : [{ kind: 'heading', text: doc.title || 'AFA Official Report', level: 1 } as PdfBlock];

  for (const block of blocks) {
    if (block.kind === 'pageBreak') {
      if (cmds.length > 0) startNewPage();
      continue;
    }

    if (block.kind === 'header') {
      const rawLines = block.lines.filter(Boolean);
      const wrappedHeaderRows = rawLines.map((line) => {
        const isOrgName = /alegria farmers association/i.test(line);
        const fs = isOrgName ? 13 : 9.5;
        const font: 'F1' | 'F2' = isOrgName ? 'F2' : 'F1';
        const wrapped = wrapText(line, contentW, fs, font === 'F2');
        return { isOrgName, fs, font, wrapped };
      });
      const titleLines = block.title ? wrapText(block.title, contentW, 13, true) : [];
      const headerHeight = wrappedHeaderRows.reduce(
        (sum, row) => sum + row.wrapped.length * (row.isOrgName ? 16 : 12.5),
        0
      );
      const totalH = headerHeight + titleLines.length * 17 + 16;
      ensureSpace(totalH);

      for (const row of wrappedHeaderRows) {
        for (const wLine of row.wrapped) {
          const w = estimateTextWidth(wLine, row.fs, row.font === 'F2');
          drawText(
            wLine,
            marginX + Math.max(0, (contentW - w) / 2),
            cursorY - row.fs,
            row.fs,
            row.font,
            row.isOrgName ? FOREST : MUTED
          );
          cursorY -= row.isOrgName ? 16 : 12.5;
        }
      }

      if (titleLines.length > 0) {
        cursorY -= 3;
        for (const tLine of titleLines) {
          const w = estimateTextWidth(tLine, 12.5, true);
          drawText(tLine, marginX + Math.max(0, (contentW - w) / 2), cursorY - 12.5, 12.5, 'F2', FOREST);
          cursorY -= 16;
        }
      }

      cursorY -= 4;
      drawLine(marginX, cursorY, marginX + contentW, cursorY, FOREST, 1.4);
      cursorY -= 12;
      continue;
    }

    if (block.kind === 'heading') {
      const level = block.level || 2;
      const fs = level === 1 ? 13 : level === 2 ? 10.5 : 9.5;
      const wrapped = wrapText(block.text, contentW, fs, true);
      const needed = wrapped.length * (fs + 4) + 14;
      ensureSpace(needed);
      cursorY -= 4;
      for (const line of wrapped) {
        drawText(line, marginX, cursorY - fs, fs, 'F2', FOREST);
        cursorY -= fs + 4;
      }
      if (level <= 2) {
        drawLine(marginX, cursorY + 1, marginX + contentW, cursorY + 1, BORDER, 0.7);
        cursorY -= 6;
      } else {
        cursorY -= 2;
      }
      continue;
    }

    if (block.kind === 'metaBox') {
      const wrappedAll: string[] = [];
      for (const rawLine of block.lines) {
        const wrapped = wrapText(rawLine, contentW - 18, 8.8, false);
        wrappedAll.push(...wrapped);
      }
      if (wrappedAll.length === 0) continue;
      const lineH = 12.5;
      const boxH = wrappedAll.length * lineH + 12;
      ensureSpace(boxH + 8);
      const boxBottom = cursorY - boxH;
      drawRect(marginX, boxBottom, contentW, boxH, BOX_BG, BORDER, 0.6);
      let textY = cursorY - 6;
      for (const line of wrappedAll) {
        drawText(line, marginX + 9, textY - 8.8, 8.8, 'F1', INK);
        textY -= lineH;
      }
      cursorY = boxBottom - 10;
      continue;
    }

    if (block.kind === 'paragraph') {
      const fs = 9.2;
      const indent = block.indent || 0;
      const font: 'F1' | 'F2' | 'F3' = block.bold ? 'F2' : block.italic ? 'F3' : 'F1';
      const wrapped = wrapText(block.text, Math.max(80, contentW - indent), fs, block.bold);
      const lineH = 13;
      for (const line of wrapped) {
        ensureSpace(lineH + 2);
        let x = marginX + indent;
        if (block.align === 'center') {
          const w = estimateTextWidth(line, fs, block.bold);
          x = marginX + Math.max(0, (contentW - w) / 2);
        } else if (block.align === 'right') {
          const w = estimateTextWidth(line, fs, block.bold);
          x = marginX + Math.max(0, contentW - w);
        }
        drawText(line, x, cursorY - fs, fs, font, block.italic ? MUTED : INK);
        cursorY -= lineH;
      }
      cursorY -= 4;
      continue;
    }

    if (block.kind === 'list') {
      const fs = 9.0;
      const lineH = 12.8;
      block.items.forEach((item, idx) => {
        const prefix = block.ordered ? `${idx + 1}. ` : '- ';
        const wrapped = wrapText(`${prefix}${item}`, contentW - 12, fs, false);
        ensureSpace(wrapped.length * lineH + 2);
        wrapped.forEach((line, lIdx) => {
          drawText(line, marginX + (lIdx === 0 ? 8 : 18), cursorY - fs, fs, 'F1', INK);
          cursorY -= lineH;
        });
      });
      cursorY -= 4;
      continue;
    }

    if (block.kind === 'table') {
      const colCount = Math.max(
        block.headers.length,
        block.rows.reduce((m, r) => Math.max(m, r.length), 0)
      );
      if (colCount === 0) continue;

      const rightAlign = new Set<number>(block.rightAlignCols || []);
      // Auto-detect right-aligned amount/count columns
      block.headers.forEach((h, idx) => {
        if (/\b(amount|php|total|balance|revenue|expense|net|share|qty|count|price)\b/i.test(h)) {
          rightAlign.add(idx);
        }
      });

      // Compute smart column weights based on header + sample content lengths
      const weights = Array.from({ length: colCount }, (_, colIdx) => {
        const headerLen = (block.headers[colIdx] || '').length;
        let sampleLen = 0;
        const limit = Math.min(block.rows.length, 25);
        for (let r = 0; r < limit; r++) {
          sampleLen = Math.max(sampleLen, Math.min(48, (block.rows[r]?.[colIdx] || '').length));
        }
        const raw = Math.max(6, Math.min(42, Math.max(headerLen, sampleLen)));
        return raw;
      });
      const weightSum = weights.reduce((a, b) => a + b, 0) || colCount;
      const colWidths = weights.map(w => (w / weightSum) * contentW);

      const cellPadX = 4;
      const cellPadY = 4;
      const headerFs = colCount > 7 ? 7.5 : 8.2;
      const bodyFs = colCount > 7 ? 7.4 : 8.2;
      const headerLineH = headerFs + 3;
      const bodyLineH = bodyFs + 3;

      const renderRow = (cells: string[], isHeader: boolean, rowIndex: number) => {
        const fs = isHeader ? headerFs : bodyFs;
        const lineH = isHeader ? headerLineH : bodyLineH;
        const wrappedCells = Array.from({ length: colCount }, (_, cIdx) => {
          const text = cells[cIdx] ?? '';
          return wrapText(text, Math.max(20, colWidths[cIdx] - cellPadX * 2), fs, isHeader);
        });
        const maxLines = Math.max(1, ...wrappedCells.map(lines => lines.length));
        const rowH = maxLines * lineH + cellPadY * 2;

        if (!isHeader && cursorY - rowH < marginBottom) {
          startNewPage();
          if (block.headers.length > 0) {
            renderRow(block.headers, true, -1);
          }
        } else if (isHeader) {
          ensureSpace(rowH + 18);
        }

        const rowBottom = cursorY - rowH;
        const bg = isHeader ? HEADER_BG : rowIndex % 2 === 1 ? ZEBRA_BG : undefined;
        let x = marginX;
        for (let cIdx = 0; cIdx < colCount; cIdx++) {
          const cw = colWidths[cIdx];
          drawRect(x, rowBottom, cw, rowH, bg, BORDER, 0.45);
          const lines = wrappedCells[cIdx];
          let textY = cursorY - cellPadY;
          for (const line of lines) {
            let tx = x + cellPadX;
            if (rightAlign.has(cIdx)) {
              const tw = estimateTextWidth(line, fs, isHeader);
              tx = Math.max(x + cellPadX, x + cw - cellPadX - tw);
            }
            drawText(line, tx, textY - fs, fs, isHeader ? 'F2' : 'F1', isHeader ? FOREST : INK);
            textY -= lineH;
          }
          x += cw;
        }
        cursorY = rowBottom;
      };

      if (block.headers.length > 0) {
        renderRow(block.headers, true, -1);
      }
      block.rows.forEach((row, rIdx) => {
        renderRow(row, false, rIdx);
      });
      cursorY -= 10;
      continue;
    }

    if (block.kind === 'signatures') {
      const entries = block.entries.filter(e => e.name || e.role || e.title);
      if (entries.length === 0) continue;
      const colW = contentW / entries.length;
      const innerW = Math.max(60, colW - 18);
      const prepped = entries.map((entry) => ({
        roleLines: entry.role ? wrapText(entry.role, innerW, 8.5, false) : [],
        nameLines: entry.name ? wrapText(entry.name, innerW, 9.0, true) : [],
        titleLines: entry.title ? wrapText(entry.title, innerW, 8.0, false) : [],
      }));
      const maxRoleLines = Math.max(0, ...prepped.map(p => p.roleLines.length));
      const maxBelowLines = Math.max(1, ...prepped.map(p => p.nameLines.length + p.titleLines.length));
      const roleBlockH = maxRoleLines > 0 ? maxRoleLines * 11 + 24 : 28;
      const belowBlockH = maxBelowLines * 11.5 + 14;
      ensureSpace(roleBlockH + belowBlockH + 26);
      cursorY -= 18;

      prepped.forEach((p, idx) => {
        const cx = marginX + idx * colW;
        let ry = cursorY;
        for (const rl of p.roleLines) {
          drawText(rl, cx, ry - 8.5, 8.5, 'F1', MUTED);
          ry -= 11;
        }
        const lineY = cursorY - roleBlockH;
        drawLine(cx, lineY, cx + innerW, lineY, INK, 0.7);
        let by = lineY - 3;
        for (const nl of p.nameLines) {
          drawText(nl, cx, by - 9.0, 9.0, 'F2', INK);
          by -= 11.5;
        }
        for (const tl of p.titleLines) {
          drawText(tl, cx, by - 8.0, 8.0, 'F1', MUTED);
          by -= 10.5;
        }
      });
      cursorY -= roleBlockH + belowBlockH + 16;
    }
  }

  if (cmds.length > 0 || pages.length === 0) {
    pages.push(cmds);
  }

  // Stamp footer with page numbers on every page
  const totalPages = pages.length;
  const footerLabel = sanitizePdfText(doc.title || 'Alegria Farmers Association (AFA) Official Report').slice(0, 72);
  pages.forEach((pageCmds, index) => {
    const pageStr = `Page ${index + 1} of ${totalPages}`;
    const footerY = 20;
    const footerLineY = 30;
    pageCmds.push(`${fmt(BORDER[0])} ${fmt(BORDER[1])} ${fmt(BORDER[2])} RG 0.5 w ${fmt(marginX)} ${fmt(footerLineY)} m ${fmt(marginX + contentW)} ${fmt(footerLineY)} l S`);
    pageCmds.push(`${fmt(MUTED[0])} ${fmt(MUTED[1])} ${fmt(MUTED[2])} rg`);
    pageCmds.push(`BT /F1 7.8 Tf 1 0 0 1 ${fmt(marginX)} ${fmt(footerY)} Tm ${encodeWinAnsiPdfLiteral(footerLabel)} Tj ET`);
    const rightW = estimateTextWidth(pageStr, 7.8, false);
    pageCmds.push(`BT /F1 7.8 Tf 1 0 0 1 ${fmt(marginX + contentW - rightW)} ${fmt(footerY)} Tm ${encodeWinAnsiPdfLiteral(pageStr)} Tj ET`);
  });

  // Assemble PDF objects with exact byte offsets
  const objects: Uint8Array[] = [];
  const pushObj = (body: string) => {
    objects.push(stringToAsciiBytes(body));
  };

  // Reserve indices:
  // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold, 5: F3 Helvetica-Oblique, 6: Info
  // 7+: alternating content stream and page dictionary
  const pageObjNumbers: number[] = [];
  const baseObjNum = 7;
  for (let i = 0; i < pages.length; i++) {
    pageObjNumbers.push(baseObjNum + i * 2 + 1);
  }

  pushObj('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  pushObj(`2 0 obj\n<< /Type /Pages /Kids [${pageObjNumbers.map(n => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);
  pushObj('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');
  pushObj('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n');
  pushObj('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>\nendobj\n');
  pushObj(`6 0 obj\n<< /Title ${encodeWinAnsiPdfLiteral(doc.title || 'AFA Report')} /Producer (AFA FAMS PDF Export) >>\nendobj\n`);

  pages.forEach((pageCmds, i) => {
    const streamObjNum = baseObjNum + i * 2;
    const pageObjNum = streamObjNum + 1;
    const streamContent = pageCmds.join('\n') + '\n';
    const streamBytes = stringToAsciiBytes(streamContent);
    const streamHeader = stringToAsciiBytes(`${streamObjNum} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
    const streamFooter = stringToAsciiBytes('endstream\nendobj\n');
    objects.push(concatBytes([streamHeader, streamBytes, streamFooter]));

    pushObj(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageW)} ${fmt(pageH)}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${streamObjNum} 0 R >>\nendobj\n`
    );
  });

  const headerBytes = new Uint8Array([
    0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, // %PDF-1.4\n
    0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A, // binary comment
  ]);

  const chunks: Uint8Array[] = [headerBytes];
  const offsets: number[] = [0];
  let byteOffset = headerBytes.length;

  for (const obj of objects) {
    offsets.push(byteOffset);
    chunks.push(obj);
    byteOffset += obj.length;
  }

  const xrefOffset = byteOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(stringToAsciiBytes(xref));

  return concatBytes(chunks);
}

const BLOCK_LINE_TAGS = new Set([
  'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'tr', 'section', 'article', 'header', 'footer', 'blockquote',
  'dt', 'dd', 'figcaption', 'pre'
]);

const STACKED_CHILDREN_CLASS = /\b(afa-who|signature|sig-col|pr-sign-col)\b/;

function shouldSkipElement(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (['script', 'style', 'noscript', 'svg', 'button', 'input', 'select', 'textarea'].includes(tag)) {
    return true;
  }
  if (el.getAttribute('data-pdf-skip') === 'true') {
    return true;
  }
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\b(no-print|pr-toolbar|afa-toolbar|afa-pdf-hint|afa-colon|print:hidden)\b/.test(cls)) {
    return true;
  }
  if (el.getAttribute('aria-hidden') === 'true') {
    return true;
  }
  return false;
}

/**
 * Extracts distinct visual lines from an element, respecting `<br>`, `<p>`, `<div>`,
 * stacked signature blocks (`.afa-who`), and skipping `.no-print` / `.afa-colon` nodes.
 */
export function extractLinesFromElement(root: Node): string[] {
  const lines: string[] = [];
  let buffer = '';

  const flush = () => {
    const clean = sanitizePdfText(buffer);
    if (clean) lines.push(clean);
    buffer = '';
  };

  const visit = (node: Node, forceChildBreaks = false) => {
    if (node.nodeType === 3) {
      const raw = node.textContent || '';
      if (raw.includes('\n') || raw.includes('\r')) {
        const parts = raw.replace(/\r\n?/g, '\n').split('\n');
        parts.forEach((part, idx) => {
          if (idx > 0) flush();
          buffer += part;
        });
      } else {
        buffer += raw;
      }
      return;
    }
    if (node.nodeType !== 1) return;

    const el = node as Element;
    if (shouldSkipElement(el)) return;
    const tag = el.tagName.toLowerCase();
    if (tag === 'br') {
      flush();
      return;
    }

    const cls = typeof el.className === 'string' ? el.className : '';
    const isBlock = forceChildBreaks || BLOCK_LINE_TAGS.has(tag);
    const stackDirectChildren = STACKED_CHILDREN_CLASS.test(cls);

    if (isBlock) flush();
    Array.from(el.childNodes).forEach((child) => {
      visit(child, stackDirectChildren && child.nodeType === 1);
    });
    if (isBlock) flush();
  };

  const rootCls = root.nodeType === 1 && typeof (root as Element).className === 'string'
    ? (root as Element).className
    : '';
  const stackRootChildren = STACKED_CHILDREN_CLASS.test(rootCls);
  Array.from(root.childNodes).forEach((child) => {
    visit(child, stackRootChildren && child.nodeType === 1);
  });
  flush();
  return lines;
}

function getCleanNodeText(node: Node): string {
  return sanitizePdfText(extractLinesFromElement(node).join(' '));
}

export function extractBlocksFromContainer(root: Element, blocks: PdfBlock[]): void {
  const walk = (el: Element) => {
    if (shouldSkipElement(el)) return;
    const tag = el.tagName.toLowerCase();
    const cls = typeof el.className === 'string' ? el.className : '';

    // Page wrappers (e.g., .pr-page, .afa-sheet, article.page)
    if (
      /\b(pr-page|afa-sheet)\b/.test(cls) ||
      (tag === 'article' && /\bpage\b/.test(cls))
    ) {
      if (blocks.length > 0 && blocks[blocks.length - 1].kind !== 'pageBreak') {
        blocks.push({ kind: 'pageBreak' });
      }
      Array.from(el.children).forEach(walk);
      return;
    }

    // Headers / letterheads
    if (tag === 'header' || /\b(header|pr-head|pr-letterhead|org-header|afa-head)\b/.test(cls)) {
      const lines = extractLinesFromElement(el);
      if (lines.length > 0) {
        blocks.push({ kind: 'header', lines });
      }
      return;
    }

    // Signature blocks
    if (/\b(signatures|pr-sign|sigs|sig-grid|afa-foot)\b/.test(cls)) {
      const entries: Array<{ role?: string; name: string; title?: string }> = [];
      for (const child of Array.from(el.children)) {
        const parts = extractLinesFromElement(child);
        if (parts.length === 0) continue;
        if (parts.length === 1) {
          entries.push({ name: parts[0] });
        } else if (parts.length === 2) {
          entries.push({ name: parts[0], title: parts[1] });
        } else {
          entries.push({ role: parts[0], name: parts[1], title: parts.slice(2).join(' · ') });
        }
      }
      if (entries.length > 0) {
        blocks.push({ kind: 'signatures', entries });
      }
      return;
    }

    // Tables (respecting colSpan in both <thead> and <tbody> so multi-subcolumn
    // layouts like `<th colSpan={3}>Names</th>` align cleanly in the exported PDF)
    if (tag === 'table') {
      const headers: string[] = [];
      const colGroups: Array<{ start: number; span: number }> = [];
      const rows: string[][] = [];

      const parseHeaderRow = (tr: Element) => {
        let colCursor = 0;
        for (const cell of Array.from(tr.querySelectorAll('th, td'))) {
          const span = Math.max(1, Number(cell.getAttribute('colspan') || 1));
          headers.push(getCleanNodeText(cell));
          colGroups.push({ start: colCursor, span });
          colCursor += span;
        }
      };

      const expandBodyRow = (tr: Element): string[] => {
        const raw: string[] = [];
        for (const cell of Array.from(tr.querySelectorAll('th, td'))) {
          const span = Math.max(1, Number(cell.getAttribute('colspan') || 1));
          raw.push(getCleanNodeText(cell));
          for (let s = 1; s < span; s++) raw.push('');
        }
        return raw;
      };

      const theadRows = Array.from(el.querySelectorAll('thead tr'));
      if (theadRows.length > 0) {
        parseHeaderRow(theadRows[theadRows.length - 1]);
      }

      const bodyRows = Array.from(el.querySelectorAll('tbody tr, tfoot tr'));
      const fallbackRows = bodyRows.length > 0 ? bodyRows : Array.from(el.querySelectorAll('tr'));
      const hasMergedHeaderGroups = colGroups.some(g => g.span > 1);

      fallbackRows.forEach((tr, idx) => {
        if (theadRows.includes(tr)) return;
        const rawCells = expandBodyRow(tr);
        if (rawCells.length === 0) return;
        if (headers.length === 0 && idx === 0 && tr.querySelectorAll('th').length === tr.querySelectorAll('th, td').length) {
          parseHeaderRow(tr);
          return;
        }
        if (hasMergedHeaderGroups) {
          const merged = colGroups.map(({ start, span }) =>
            rawCells
              .slice(start, start + span)
              .map(c => c.trim())
              .filter(Boolean)
              .join(' ')
          );
          rows.push(merged);
        } else {
          rows.push(rawCells);
        }
      });

      if (headers.length > 0 || rows.length > 0) {
        blocks.push({ kind: 'table', headers, rows });
      }
      return;
    }

    // Lists
    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children)
        .filter(c => c.tagName.toLowerCase() === 'li')
        .map(getCleanNodeText)
        .filter(Boolean);
      if (items.length > 0) {
        blocks.push({ kind: 'list', items, ordered: tag === 'ol' });
      }
      return;
    }

    // Headings
    if (['h1', 'h2', 'h3', 'h4'].includes(tag) || /\b(section-title|pr-title|pr-subtitle|report-title|subheading)\b/.test(cls)) {
      const text = getCleanNodeText(el);
      if (text) {
        const level: 1 | 2 | 3 = tag === 'h1' || /\b(pr-title|report-title)\b/.test(cls) ? 1 : tag === 'h2' || /\b(section-title|pr-subtitle)\b/.test(cls) ? 2 : 3;
        blocks.push({ kind: 'heading', text, level });
      }
      return;
    }

    // Meta / summary boxes
    if (/\b(meta|meta-grid|summary-box|summary|formula-note|pr-remarks)\b/.test(cls)) {
      const lines = Array.from(el.children).length > 0
        ? Array.from(el.children).map(getCleanNodeText).filter(Boolean)
        : (el.textContent || '').split(/\n+/).map(sanitizePdfText).filter(Boolean);
      if (lines.length > 0) {
        blocks.push({ kind: 'metaBox', lines });
      }
      return;
    }

    // Financial statement key/value lines (`.line` with label + amount) and inventory rows
    if (/\bline\b/.test(cls) && el.children.length === 2) {
      const left = getCleanNodeText(el.children[0]);
      const right = getCleanNodeText(el.children[1]);
      if (left || right) {
        blocks.push({
          kind: 'paragraph',
          text: right ? `${left} : ${right}` : left,
          bold: /\bbold\b/.test(cls),
          indent: /\bindent\b/.test(cls) ? 14 : 0,
        });
      }
      return;
    }

    if (/\binventory-row\b/.test(cls)) {
      const text = Array.from(el.children).map(getCleanNodeText).filter(Boolean).join('  ');
      if (text) {
        blocks.push({ kind: 'paragraph', text, indent: 8 });
      }
      return;
    }

    // Paragraphs
    if (tag === 'p') {
      const text = getCleanNodeText(el);
      if (text) {
        blocks.push({
          kind: 'paragraph',
          text,
          italic: /\b(italic|note|pr-empty|pr-seg-note)\b/.test(cls),
          align: /\b(text-center|pr-closing|seal-stamp)\b/.test(cls) ? 'center' : 'left',
        });
      }
      return;
    }

    // Leaf text-only div
    if (el.children.length === 0) {
      const text = getCleanNodeText(el);
      if (text) {
        blocks.push({
          kind: 'paragraph',
          text,
          align: /\b(text-center|pr-closing|seal-stamp)\b/.test(cls) ? 'center' : 'left',
        });
      }
      return;
    }

    // Recurse into generic containers
    Array.from(el.children).forEach(walk);
  };

  Array.from(root.children).forEach(walk);
}

function sanitizePdfFilename(filename: string): string {
  const stripped = filename.replace(/\.pdf$/i, '').trim();
  const safe = stripped
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'AFA-Official-Report';
  return `${safe}.pdf`;
}

/**
 * Parses a standalone printable HTML report into a real binary PDF file and
 * triggers an immediate `.pdf` file download (no print dialog).
 */
export function downloadHtmlAsPdf(
  html: string,
  filename: string,
  options: { orientation?: PdfOrientation; title?: string } = {}
): void {
  if (typeof DOMParser === 'undefined') return;
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const detectedLandscape = /@page\s*\{[^}]*landscape/i.test(html);
  const orientation: PdfOrientation = options.orientation || (detectedLandscape ? 'landscape' : 'portrait');
  const title = options.title || sanitizePdfText(parsed.title || filename);

  const blocks: PdfBlock[] = [];
  if (parsed.body) {
    extractBlocksFromContainer(parsed.body, blocks);
  }
  if (blocks.length === 0) {
    const fallbackText = sanitizePdfText(parsed.body?.textContent || '');
    if (fallbackText) {
      blocks.push({ kind: 'heading', text: title, level: 1 });
      blocks.push({ kind: 'paragraph', text: fallbackText });
    }
  }

  const pdfBytes = buildPdfBytes({ title, orientation, blocks });
  downloadBlobFile(pdfBytes, sanitizePdfFilename(filename), 'application/pdf');
}

/**
 * Extracts structured content from a live rendered DOM report container
 * (excluding `.no-print` toolbars) and triggers an immediate `.pdf` download.
 */
export function downloadElementAsPdf(
  element: HTMLElement | null,
  filename: string,
  options: { orientation?: PdfOrientation; title?: string } = {}
): boolean {
  if (!element) return false;
  const title = options.title || filename.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ');
  const blocks: PdfBlock[] = [];
  extractBlocksFromContainer(element, blocks);

  if (blocks.length === 0) {
    const fallbackText = sanitizePdfText(element.textContent || '');
    if (fallbackText) {
      blocks.push({ kind: 'heading', text: title, level: 1 });
      blocks.push({ kind: 'paragraph', text: fallbackText });
    }
  }

  const pdfBytes = buildPdfBytes({
    title,
    orientation: options.orientation || 'portrait',
    blocks,
  });
  downloadBlobFile(pdfBytes, sanitizePdfFilename(filename), 'application/pdf');
  return true;
}
