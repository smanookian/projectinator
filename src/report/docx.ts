// The report as a Word document (A4). Charts go in as SVG with a PNG fallback.

import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, Packer, PageNumber, Paragraph,
  ShadingType, Table, TableCell, TableLayoutType, TableRow, TabStopType, TextRun, WidthType, type ParagraphChild,
} from "docx";
import { charColumns, fitColumns } from "./layout.js";
import type { Block, ReportDoc } from "./content.js";
import { RAG_TONE } from "./content.js";
import { chartSvg, CHART_WIDTH, PALETTE } from "./charts.js";
import { fit, svgToPng, type Logo } from "./assets.js";

const hex = (c: string) => c.replace("#", "").toUpperCase();
const FONT = "Calibri";
/** Content width in px and twips (A4, 2 cm margins). */
const CONTENT_PX = 640;
const CONTENT_TW = 11906 - 2 * 1134;

const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const RULE = { style: BorderStyle.SINGLE, size: 4, color: hex(PALETTE.grid) };

const run = (text: string, o: { bold?: boolean; color?: string; size?: number } = {}) =>
  new TextRun({ text, bold: o.bold, color: o.color ? hex(o.color) : undefined, size: o.size ? o.size * 2 : undefined, font: FONT });

const para = (children: ParagraphChild[], o: { after?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}) =>
  new Paragraph({ children, spacing: { after: o.after ?? 120 }, alignment: o.align });

function table(head: string[], rows: string[][], right: number[] = []): Table {
  // ~100 twips per character at 9.5 pt, plus the cell margins.
  const widths = fitColumns(charColumns(head, rows, 100, 260), CONTENT_TW).map(Math.round);
  const cell = (text: string, i: number, header: boolean) =>
    new TableCell({
      width: { size: widths[i]!, type: WidthType.DXA },
      children: [new Paragraph({ children: [run(text, { bold: header, size: 9.5 })], alignment: right.includes(i) ? AlignmentType.RIGHT : AlignmentType.LEFT })],
      shading: header ? { type: ShadingType.CLEAR, fill: "F3F4F6", color: "auto" } : undefined,
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
    });
  return new Table({
    width: { size: CONTENT_TW, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: { ...NO_BORDERS, bottom: RULE, insideHorizontal: RULE },
    rows: [
      new TableRow({ tableHeader: true, children: head.map((h, i) => cell(h, i, true)) }),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: head.map((_, i) => cell(r[i] ?? "", i, false)) })),
    ],
  });
}

function blocks(b: Block): (Paragraph | Table)[] {
  switch (b.kind) {
    case "heading":
      return [new Paragraph({ children: [run(b.text, { bold: true, size: 11.5 })], spacing: { before: 160, after: 80 }, keepNext: true })];
    case "text":
      return [new Paragraph({ children: [run(b.text, { color: b.muted ? PALETTE.muted : undefined, size: 10.5 })], spacing: { after: 160 }, keepNext: true })];
    case "bullets":
      return b.items.map((item, i) => new Paragraph({ children: [run(item, { size: 10.5 })], bullet: { level: 0 }, spacing: { after: i === b.items.length - 1 ? 160 : 60 } }));
    case "facts":
      return [
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: NO_BORDERS,
          rows: b.rows.map(([k, v]) => new TableRow({
            children: [
              new TableCell({ width: { size: 28, type: WidthType.PERCENTAGE }, children: [para([run(k, { color: PALETTE.muted, size: 10.5 })], { after: 40 })] }),
              new TableCell({ width: { size: 72, type: WidthType.PERCENTAGE }, children: [para([run(v, { bold: true, size: 10.5 })], { after: 40 })] }),
            ],
          })),
        }),
        para([], { after: 120 }),
      ];
    case "table":
      return [table(b.head, b.rows, b.right), para([], { after: 120 })];
    case "chart": {
      const { svg, height } = chartSvg(b.chart);
      const size = { width: CONTENT_PX, height: Math.round((height / CHART_WIDTH) * CONTENT_PX) };
      // PNG, not SVG: Word, LibreOffice, Google Docs and OnlyOffice all draw it the same.
      const image = new ImageRun({ type: "png", data: svgToPng(svg, 2.5), transformation: size });
      const out: Paragraph[] = [new Paragraph({ children: [image], spacing: { before: 80, after: b.caption ? 60 : 200 }, keepNext: !!b.caption })];
      if (b.caption) out.push(para([run(b.caption, { color: PALETTE.muted, size: 9 })], { after: 200 }));
      return out;
    }
    case "status": {
      const tone = PALETTE[RAG_TONE[b.rag]];
      const tint = { green: "ECFDF5", amber: "FFFBEB", red: "FEF2F2" }[b.rag];
      return [
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: { ...NO_BORDERS, left: { style: BorderStyle.SINGLE, size: 36, color: hex(tone) } },
          rows: [new TableRow({
            children: [new TableCell({
              shading: { type: ShadingType.CLEAR, fill: tint, color: "auto" },
              margins: { top: 140, bottom: 140, left: 200, right: 200 },
              children: [new Paragraph({ children: [run(`${b.label}.  `, { bold: true, color: tone, size: 11 }), run(b.text, { size: 11 })] })],
            })],
          })],
        }),
        para([], { after: 160 }),
      ];
    }
  }
}

export async function renderDocx(doc: ReportDoc, logo?: Logo): Promise<Buffer> {
  const meta = [doc.preparedFor && `For ${doc.preparedFor}`, doc.preparedBy && `By ${doc.preparedBy}`, doc.period && `Period: ${doc.period}`, `Issued ${doc.date}`].filter(Boolean).join("   ·   ");
  const titleCell = new TableCell({
    width: { size: logo ? 75 : 100, type: WidthType.PERCENTAGE },
    children: [
      new Paragraph({ children: [run(doc.title, { bold: true, size: 22 })], spacing: { after: 60 } }),
      para([run(doc.project, { color: PALETTE.muted, size: 13 })], { after: 80 }),
      para([run(meta, { color: PALETTE.muted, size: 10 })], { after: 0 }),
    ],
  });
  const header = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { ...NO_BORDERS, bottom: { style: BorderStyle.SINGLE, size: 6, color: hex(PALETTE.line) } },
    rows: [new TableRow({
      children: logo
        ? [titleCell, new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new ImageRun({ type: logo.type, data: logo.data, transformation: fit(logo.width, logo.height, 170, 72) })] })],
          })]
        : [titleCell],
    })],
  });

  const body: (Paragraph | Table)[] = [header, para([], { after: 200 })];
  for (const s of doc.sections) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(s.title, { bold: true, color: PALETTE.accent, size: 15 })], spacing: { before: 240, after: 120 }, keepNext: true }));
    for (const b of s.blocks) body.push(...blocks(b));
  }

  const document = new Document({
    title: doc.title,
    subject: doc.project,
    creator: doc.preparedBy ?? "Projectinator",
    styles: { default: { document: { run: { font: FONT, size: 21, color: hex(PALETTE.text) } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            tabStops: [{ type: TabStopType.RIGHT, position: 11906 - 2 * 1134 }],
            children: [
              run(`${doc.project} · ${doc.title}`, { color: PALETTE.muted, size: 8.5 }),
              new TextRun({ children: ["\tPage ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], color: hex(PALETTE.muted), size: 17, font: FONT }),
            ],
          })],
        }),
      },
      children: body,
    }],
  });
  return Packer.toBuffer(document);
}
