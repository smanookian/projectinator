// The report as a PowerPoint deck (16:9): a title slide with the overall status, then a slide
// per section (continued on the next slide when it doesn't fit). Charts are native PowerPoint
// charts, so they can be restyled or edited in the deck.

import PptxGenJS from "pptxgenjs";
import type { Block, ReportDoc, Section } from "./content.js";
import { RAG_TONE } from "./content.js";
import { PALETTE } from "./charts.js";
import { fit, type Logo } from "./assets.js";
import { charColumns, fitColumns } from "./layout.js";

const hex = (c: string) => c.replace("#", "").toUpperCase();
const FONT = "Calibri";
const W = 13.333;
const X = 0.6;
const CW = W - 2 * X;
const TOP = 1.3;
const BOTTOM = 6.85;
/** Rough text metrics at 14 pt across the content width: characters per line, inches per line. */
const CHARS = (w: number, pt: number) => Math.floor((w * 72) / (pt * 0.5));
const LINE = (pt: number) => (pt * 1.25) / 72;

const lines = (text: string, w: number, pt: number) => Math.max(1, Math.ceil(text.length / CHARS(w, pt)));
/** A logo fitted into (maxW × maxH) inches, as pptxgenjs image options. */
const logoBox = (logo: Logo, x: number, y: number, maxW: number, maxH: number) => {
  const { width: w, height: h } = fit(logo.width, logo.height, maxW, maxH);
  return { data: `image/${logo.type === "jpg" ? "jpeg" : "png"};base64,${logo.data.toString("base64")}`, x: x < 0 ? -x - w : x, y, w, h };
};

/** pptxgenjs ships ES syntax in a non-"module" package: Node's ESM loader hands over the class,
 *  tsx (tests, `npm start`) a namespace with it under `default`. */
const Pptx: typeof PptxGenJS = (PptxGenJS as unknown as { default?: typeof PptxGenJS }).default ?? PptxGenJS;

export async function renderPptx(doc: ReportDoc, logo?: Logo): Promise<Buffer> {
  const pptx = new Pptx();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = doc.title;
  pptx.subject = doc.project;
  pptx.author = doc.preparedBy ?? "Projectinator";

  const footer = `${doc.project} · ${doc.date}`;
  pptx.defineSlideMaster({
    title: "BODY",
    background: { color: "FFFFFF" },
    objects: [
      { rect: { x: 0, y: 0, w: W, h: 0.08, fill: { color: hex(PALETTE.accent) } } },
      { line: { x: X, y: 7.0, w: CW, h: 0, line: { color: hex(PALETTE.grid), width: 0.75 } } },
      { text: { text: footer, options: { x: X, y: 7.05, w: CW - 1.5, h: 0.3, fontFace: FONT, fontSize: 10, color: hex(PALETTE.muted) } } },
      // Negative x: right-aligned at that edge.
      ...(logo ? [{ image: logoBox(logo, -(W - X), 0.3, 1.6, 0.6) }] : []),
    ],
    slideNumber: { x: W - X - 0.6, y: 7.05, w: 0.6, h: 0.3, fontFace: FONT, fontSize: 10, color: hex(PALETTE.muted), align: "right" },
  });

  // Title slide.
  const title = pptx.addSlide();
  title.background = { color: "FFFFFF" };
  title.addShape("rect", { x: 0, y: 0, w: 0.25, h: 7.5, fill: { color: hex(PALETTE.accent) } });
  if (logo) title.addImage(logoBox(logo, 1, 0.8, 3, 1.3));
  title.addText(doc.title, { x: 1, y: 2.3, w: 11, h: 1, fontFace: FONT, fontSize: 36, bold: true, color: hex(PALETTE.text), valign: "bottom" });
  title.addText(doc.project, { x: 1, y: 3.35, w: 11, h: 0.8, fontFace: FONT, fontSize: 20, color: hex(PALETTE.muted), valign: "top" });
  const meta = [doc.preparedFor && `For ${doc.preparedFor}`, doc.preparedBy && `By ${doc.preparedBy}`, doc.period && `Period: ${doc.period}`, `Issued ${doc.date}`].filter(Boolean) as string[];
  title.addText(meta.join("\n"), { x: 1, y: 4.3, w: 7, h: 1.4, fontFace: FONT, fontSize: 14, color: hex(PALETTE.muted), valign: "top" });
  const tone = hex(PALETTE[RAG_TONE[doc.status.rag]]);
  title.addShape("roundRect", { x: 1, y: 5.9, w: 2.2, h: 0.55, fill: { color: tone }, rectRadius: 0.1 });
  title.addText(doc.status.label, { x: 1, y: 5.9, w: 2.2, h: 0.55, fontFace: FONT, fontSize: 16, bold: true, color: "FFFFFF", align: "center", valign: "middle" });
  title.addText(doc.status.text, { x: 3.45, y: 5.75, w: 9.2, h: 0.85, fontFace: FONT, fontSize: 13, color: hex(PALETTE.text), valign: "middle" });

  for (const s of doc.sections) sectionSlides(pptx, s);

  return (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
}

function sectionSlides(pptx: PptxGenJS, s: Section): void {
  let slide!: PptxGenJS.Slide;
  let y = TOP;
  let page = 0;
  const newSlide = () => {
    slide = pptx.addSlide({ masterName: "BODY" });
    slide.addText(page ? `${s.title} (continued)` : s.title, { x: X, y: 0.35, w: CW - 1.6, h: 0.7, fontFace: FONT, fontSize: 26, bold: true, color: hex(PALETTE.text) });
    page++;
    y = TOP;
  };
  /** Room for `h` inches, or a fresh slide (unless this one is still empty). */
  const room = (h: number) => {
    if (y + h > BOTTOM && y > TOP) newSlide();
  };
  newSlide();

  const tableRows = (head: string[], rows: string[][], right: number[] = []) => [
    head.map((h, i) => ({ text: h, options: { bold: true, fill: { color: "F3F4F6" }, align: right.includes(i) ? ("right" as const) : ("left" as const) } })),
    ...rows.map((r) => head.map((_, i) => ({ text: r[i] ?? "", options: { align: right.includes(i) ? ("right" as const) : ("left" as const) } }))),
  ];
  /** 12 pt: about 0.09 in per character; cells pad 0.1 in a side. */
  const TABLE_PT = 12;
  const rowHeight = (cells: string[], colW: number[]) => Math.max(...cells.map((c, i) => lines(c, colW[i]! - 0.2, TABLE_PT))) * LINE(TABLE_PT) + 0.14;

  const place = (b: Block) => {
    switch (b.kind) {
      case "heading":
        room(0.9);
        slide.addText(b.text, { x: X, y, w: CW, h: 0.4, fontFace: FONT, fontSize: 16, bold: true, color: hex(PALETTE.text) });
        y += 0.45;
        return;
      case "text": {
        const h = lines(b.text, CW, 14) * LINE(14) + 0.15;
        room(h);
        slide.addText(b.text, { x: X, y, w: CW, h, fontFace: FONT, fontSize: 14, color: hex(b.muted ? PALETTE.muted : PALETTE.text), valign: "top" });
        y += h + 0.1;
        return;
      }
      case "bullets": {
        let items = b.items;
        while (items.length) {
          // As many bullets as fit on this slide.
          let h = 0.1, n = 0;
          for (const it of items) {
            const ih = lines(it, CW - 0.4, 14) * LINE(14) + 0.08;
            if (y + h + ih > BOTTOM && n > 0) break;
            h += ih;
            n++;
          }
          slide.addText(items.slice(0, n).map((it) => ({ text: it, options: { bullet: { indent: 18 }, breakLine: true, paraSpaceAfter: 4 } })), { x: X, y, w: CW, h, fontFace: FONT, fontSize: 14, color: hex(PALETTE.text), valign: "top" });
          y += h + 0.1;
          items = items.slice(n);
          if (items.length) newSlide();
        }
        return;
      }
      case "facts": {
        const h = b.rows.length * 0.38;
        room(h);
        slide.addTable(b.rows.map(([k, v]) => [{ text: k, options: { color: hex(PALETTE.muted) } }, { text: v, options: { bold: true } }]), {
          x: X, y, w: CW, colW: [3, CW - 3], fontFace: FONT, fontSize: 14, color: hex(PALETTE.text), rowH: 0.38, valign: "middle", margin: 0.04,
        });
        y += h + 0.2;
        return;
      }
      case "table": {
        const colW = fitColumns(charColumns(b.head, b.rows, 0.09, 0.25), CW);
        const headH = rowHeight(b.head, colW);
        const heights = b.rows.map((r) => rowHeight(r, colW));
        // Rows that don't fit continue on the next slide, under a repeated header.
        let at = 0;
        room(headH + (heights[0] ?? 0));
        while (at < b.rows.length) {
          let h = headH, n = 0;
          while (at + n < b.rows.length && (y + h + heights[at + n]! <= BOTTOM || n === 0)) h += heights[at + n++]!;
          slide.addTable(tableRows(b.head, b.rows.slice(at, at + n), b.right), {
            x: X, y, w: CW, colW, rowH: [headH, ...heights.slice(at, at + n)], fontFace: FONT, fontSize: TABLE_PT, color: hex(PALETTE.text), valign: "middle",
            border: { type: "solid", pt: 0.5, color: hex(PALETTE.grid) }, margin: [0.03, 0.1, 0.03, 0.1],
          });
          y += h + 0.2;
          at += n;
          if (at < b.rows.length) newSlide();
        }
        return;
      }
      case "chart": {
        const h = 4.3;
        room(h + (b.caption ? 0.4 : 0));
        const c = b.chart;
        if (c.kind === "burnup") {
          const labels = c.done.map((_, i) => String(i));
          slide.addChart(pptx.ChartType.line, [
            { name: "Done", labels, values: c.done },
            { name: "Scope (all tasks in the backlog)", labels, values: c.scope },
          ], {
            x: X, y, w: CW, h, chartColors: [hex(PALETTE.good), hex(PALETTE.warn)], lineDataSymbol: "none", lineSize: 3,
            showCatAxisTitle: true, catAxisTitle: "Task runs, retries included", catAxisTitleFontSize: 11, catAxisTitleColor: hex(PALETTE.muted),
            showLegend: true, legendPos: "b", legendFontFace: FONT, legendFontSize: 12,
            showTitle: true, title: c.title, titleFontFace: FONT, titleFontSize: 16, titleColor: hex(PALETTE.text),
            catAxisLabelFontSize: 11, valAxisLabelFontSize: 11, valAxisMinVal: 0, valGridLine: { color: hex(PALETTE.grid), size: 0.75 },
          });
        } else {
          // A horizontal bar chart draws its first category at the bottom: reversed, the biggest is on top.
          const items = [...c.items].reverse();
          slide.addChart(pptx.ChartType.bar, [{ name: "Spent", labels: items.map((i) => i.label), values: items.map((i) => i.value) }], {
            x: X, y, w: CW, h, barDir: "bar", chartColors: [hex(PALETTE.accent)],
            showValue: true, dataLabelFormatCode: "$0.00", dataLabelFontSize: 12, dataLabelPosition: "outEnd", valAxisHidden: true, valGridLine: { style: "none" },
            showTitle: true, title: c.title, titleFontFace: FONT, titleFontSize: 16, titleColor: hex(PALETTE.text), catAxisLabelFontSize: 12, catAxisLabelFontFace: FONT,
          });
        }
        y += h + 0.05;
        if (b.caption) {
          slide.addText(b.caption, { x: X, y, w: CW, h: 0.35, fontFace: FONT, fontSize: 11, color: hex(PALETTE.muted) });
          y += 0.4;
        }
        return;
      }
      case "status": {
        const h = Math.max(0.8, lines(b.text, CW - 2.6, 14) * LINE(14) + 0.3);
        room(h);
        const tone = hex(PALETTE[RAG_TONE[b.rag]]);
        slide.addShape("rect", { x: X, y, w: CW, h, fill: { color: { green: "ECFDF5", amber: "FFFBEB", red: "FEF2F2" }[b.rag] } });
        slide.addShape("rect", { x: X, y, w: 0.1, h, fill: { color: tone } });
        slide.addText(b.label, { x: X + 0.3, y, w: 2, h, fontFace: FONT, fontSize: 18, bold: true, color: tone, valign: "middle" });
        slide.addText(b.text, { x: X + 2.4, y, w: CW - 2.6, h, fontFace: FONT, fontSize: 14, color: hex(PALETTE.text), valign: "middle" });
        y += h + 0.25;
        return;
      }
    }
  };
  for (const b of s.blocks) place(b);
}
