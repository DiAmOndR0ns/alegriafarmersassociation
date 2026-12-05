import { describe, expect, it } from 'vitest';
import { buildPdfBytes, extractBlocksFromContainer, extractLinesFromElement, PdfBlock, sanitizePdfText } from './pdfExport';

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

describe('pdfExport direct PDF generator', () => {
  it('sanitizes currency and symbol characters cleanly for WinAnsi PDF text', () => {
    expect(sanitizePdfText('Total: ₱21,500 ✓ → Done')).toBe('Total: PHP 21,500 [OK] -> Done');
  });

  it('produces a structurally valid PDF 1.4 binary with exact xref byte offsets', () => {
    const bytes = buildPdfBytes({
      title: 'AFA Official Financial Report 2026',
      orientation: 'portrait',
      blocks: [
        {
          kind: 'header',
          lines: [
            'Republic of the Philippines',
            'ALEGRIA FARMERS ASSOCIATION (AFA)',
            'Barangay Alegria, Tuburan, Cebu',
          ],
          title: 'OFFICIAL TREASURER REPORT',
        },
        {
          kind: 'metaBox',
          lines: ['Period: January 2026', 'Prepared by: Gracelyn P. Asendiente'],
        },
        { kind: 'heading', text: '1. Totals by Category', level: 2 },
        {
          kind: 'table',
          headers: ['Category', 'Records', 'Amount (PHP)'],
          rows: [
            ['Membership Dues', '42', 'PHP 21,000.00'],
            ['Feeds', '3', 'PHP 8,500.00'],
          ],
        },
        {
          kind: 'signatures',
          entries: [
            { role: 'Prepared by:', name: 'GRACELYN ASENDIENTE', title: 'Treasurer' },
            { role: 'Attested by:', name: 'ELENA VILLARIN', title: 'President' },
          ],
        },
      ],
    });

    const text = bytesToLatin1(bytes);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Type /Catalog');
    expect(text).toContain('/Type /Pages');
    expect(text).toContain('/Count 1');
    expect(text).toContain('Membership Dues');
    expect(text).toContain('Page 1 of 1');

    // Verify startxref points exactly to the `xref` keyword in the binary
    const startXrefMatch = text.match(/startxref\n(\d+)\n%%EOF/);
    expect(startXrefMatch).not.toBeNull();
    const xrefOffset = Number(startXrefMatch![1]);
    expect(text.slice(xrefOffset, xrefOffset + 4)).toBe('xref');
  });

  it('automatically paginates long tables across multiple pages with repeated headers', () => {
    const rows = Array.from({ length: 80 }, (_, idx) => [
      `2026-01-${String((idx % 28) + 1).padStart(2, '0')}`,
      `Member #${idx + 1} Annual Membership Dues & Sinking Fund`,
      'PHP 500.00',
    ]);

    const bytes = buildPdfBytes({
      title: 'AFA Dues Ledger 2026',
      orientation: 'landscape',
      blocks: [
        { kind: 'heading', text: 'Membership Dues Collection', level: 1 },
        { kind: 'table', headers: ['Date', 'Description', 'Amount'], rows },
      ],
    });

    const text = bytesToLatin1(bytes);
    const countMatch = text.match(/\/Count (\d+)/);
    expect(countMatch).not.toBeNull();
    const pageCount = Number(countMatch![1]);
    expect(pageCount).toBeGreaterThan(1);
    expect(text).toContain(`Page ${pageCount} of ${pageCount}`);
  });

  it('extracts separate header lines, stacked signatures, and colSpan-merged table columns cleanly', () => {
    const textNode = (value: string) => ({ nodeType: 3, textContent: value });
    const makeEl = (
      tagName: string,
      opts: { className?: string; attrs?: Record<string, string>; children?: any[] } = {}
    ): any => {
      const childNodes = opts.children || [];
      const children = childNodes.filter((n) => n.nodeType === 1);
      const attrs = opts.attrs || {};
      const el: any = {
        nodeType: 1,
        tagName: tagName.toUpperCase(),
        className: opts.className || '',
        childNodes,
        children,
        getAttribute: (name: string) => attrs[name] ?? null,
        querySelectorAll: (selector: string) => {
          const out: any[] = [];
          const selectors = selector.split(',').map((s) => s.trim().toLowerCase());
          const walk = (node: any, ancestors: string[]) => {
            for (const c of node.children || []) {
              const t = c.tagName.toLowerCase();
              const matched = selectors.some((sel) => {
                const parts = sel.split(/\s+/);
                if (parts.length === 1) return t === parts[0];
                return t === parts[1] && ancestors.includes(parts[0]);
              });
              if (matched) out.push(c);
              walk(c, [...ancestors, t]);
            }
          };
          walk(el, [tagName.toLowerCase()]);
          return out;
        }
      };
      return el;
    };

    const header = makeEl('header', {
      className: 'afa-head',
      children: [
        makeEl('p', { children: [textNode('Republic of the Philippines')] }),
        makeEl('p', { children: [textNode('Province of Cebu')] }),
        makeEl('p', { children: [textNode('Alegria Farmers Association (AFA)')] }),
      ]
    });
    expect(extractLinesFromElement(header)).toEqual([
      'Republic of the Philippines',
      'Province of Cebu',
      'Alegria Farmers Association (AFA)'
    ]);

    const table = makeEl('table', {
      className: 'afa-table',
      children: [
        makeEl('thead', {
          children: [
            makeEl('tr', {
              children: [
                makeEl('th', { children: [textNode('Position')] }),
                makeEl('th', { attrs: { colspan: '3' }, children: [textNode('Names')] }),
                makeEl('th', { children: [textNode('Contact Number')] }),
              ]
            })
          ]
        }),
        makeEl('tbody', {
          children: [
            makeEl('tr', {
              children: [
                makeEl('td', { children: [textNode('President')] }),
                makeEl('td', {
                  children: [
                    makeEl('span', { className: 'afa-colon', children: [textNode(':')] }),
                    textNode('Admin')
                  ]
                }),
                makeEl('td', { children: [] }),
                makeEl('td', { children: [textNode('Diamante')] }),
                makeEl('td', { children: [textNode('09171234567')] }),
              ]
            })
          ]
        })
      ]
    });

    const footer = makeEl('footer', {
      className: 'afa-foot',
      children: [
        makeEl('div', {
          children: [
            makeEl('div', { children: [textNode('Certified True and Correct:')] }),
            makeEl('div', {
              className: 'afa-who',
              children: [
                makeEl('span', { children: [textNode('Aella')] }),
                makeEl('span', { children: [textNode('Secretary')] }),
              ]
            })
          ]
        })
      ]
    });

    const root = makeEl('div', { children: [header, table, footer] });
    const blocks: PdfBlock[] = [];
    extractBlocksFromContainer(root, blocks);

    expect(blocks[0]).toEqual({
      kind: 'header',
      lines: ['Republic of the Philippines', 'Province of Cebu', 'Alegria Farmers Association (AFA)']
    });
    expect(blocks[1]).toEqual({
      kind: 'table',
      headers: ['Position', 'Names', 'Contact Number'],
      rows: [['President', 'Admin Diamante', '09171234567']]
    });
    expect(blocks[2]).toEqual({
      kind: 'signatures',
      entries: [{ role: 'Certified True and Correct:', name: 'Aella', title: 'Secretary' }]
    });
  });
});
