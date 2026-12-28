// The report as a PDF (A4).

import PDFDocument from "pdfkit";
import type { Block, ReportDoc, Rag } from "./content.js";
import { RAG_TONE } from "./content.js";
import { chartSvg, CHART_WIDTH, PALETTE } from "./charts.js";
import { fit, svgToPng, systemFonts, type Logo } from "./assets.js";
import { fitColumns } from "./layout.js";

const PAGE = { w: 595.28, h: 841.89 };
const M = 56;
const CW = PAGE.w - 2 * M;
const BOTTOM = PAGE.h - M - 18; // room for the footer

const TINT: Record<Rag, string> = { green: "#ecfdf5", amber: "#fffbeb", red: "#fef2f2" };

/** Built-in Helvetica only has Windows-1252: map the characters we write, drop the rest. */
const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".split(""));
function winAnsi(s: string): string {
  return s
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(/[✓✔]/g, "v")
    .replace(/[▲△]/g, "^")
    .replace(/./gu, (ch) => (ch.codePointAt(0)! < 256 || WIN_ANSI_EXTRA.has(ch) ? ch : "?"));
}

export async function renderPdf(doc: ReportDoc, logo?: Logo): Promise<Buffer> {
  const pdf = new PDFDocument({ size: "A4", margins: { top: M, bottom: M, left: M, right: M }, bufferPages: true, info: { Title: doc.title, Subject: doc.project, Author: doc.preparedBy ?? "" } });
  const chunks: Buffer[] = [];
  pdf.on("data", (c: Buffer) => chunks.push(c));
  const finished = new Promise<Buffer>((res) => pdf.on("end", () => res(Buffer.concat(chunks))));

  const fonts = systemFonts();
  if (fonts) {
    pdf.registerFont("R", fonts.regular);
    pdf.registerFont("B", fonts.bold);
  }
  const R = fonts ? "R" : "Helvetica";
  const B = fonts ? "B" : "Helvetica-Bold";
  const t = fonts ? (s: string) => s : winAnsi;

  const space = (h: number) => {
    if (pdf.y + h > BOTTOM) pdf.addPage();
  };
  const textH = (s: string, font: string, size: number, width = CW) => pdf.font(font).fontSize(size).heightOfString(t(s), { width });

  // Header: logo on the right, title and project on the left.
  const top = M;
  let logoW = 0;
  if (logo) {
    const box = fit(logo.width, logo.height, 130, 56);
    logoW = box.width + 16;
    pdf.image(logo.data, M + CW - box.width, top, box);
  }
  pdf.font(B).fontSize(22).fillColor(PALETTE.text).text(t(doc.title), M, top, { width: CW - logoW });
  pdf.font(R).fontSize(13).fillColor(PALETTE.muted).text(t(doc.project), { width: CW - logoW });
  const meta = [doc.preparedFor && `For ${doc.preparedFor}`, doc.preparedBy && `By ${doc.preparedBy}`, doc.period && `Period: ${doc.period}`, `Issued ${doc.date}`].filter(Boolean).join("   ·   ");
  pdf.moveDown(0.4).font(R).fontSize(10).fillColor(PALETTE.muted).text(t(meta), { width: CW - logoW });
  pdf.y = Math.max(pdf.y, top + 56) + 10;
  pdf.moveTo(M, pdf.y).lineTo(M + CW, pdf.y).lineWidth(1).strokeColor(PALETTE.line).stroke();
  pdf.y += 14;

  const table = (head: string[], rows: string[][], right: number[] = []) => {
    const size = 9.5, pad = 5;
    const natural = head.map((h, c) => {
      const cells = rows.map((r) => pdf.font(R).fontSize(size).widthOfString(t(r[c] ?? "")));
      return Math.max(pdf.font(B).fontSize(size).widthOfString(t(h)), ...cells) + 2 * pad + 1;
    });
    const widths = fitColumns(natural, CW);
    const rowH = (cells: string[], font: string) => Math.max(...cells.map((c, i) => textH(c, font, size, widths[i]! - 2 * pad))) + 2 * pad;
    // The header never sits alone at the bottom of a page.
    if (rows[0]) space(rowH(head, B) + rowH(rows[0], R));
    const drawRow = (cells: string[], header: boolean) => {
      const font = header ? B : R;
      const h = rowH(cells, font);
      if (pdf.y + h > BOTTOM) {
        pdf.addPage();
        if (!header) drawRow(head, true);
      }
      const y = pdf.y;
      if (header) pdf.rect(M, y, CW, h).fill("#f3f4f6");
      let x = M;
      cells.forEach((c, i) => {
        pdf.font(font).fontSize(size).fillColor(PALETTE.text).text(t(c), x + pad, y + pad, { width: widths[i]! - 2 * pad, align: right.includes(i) ? "right" : "left" });
        x += widths[i]!;
      });
      pdf.moveTo(M, y + h).lineTo(M + CW, y + h).lineWidth(0.5).strokeColor(PALETTE.grid).stroke();
      pdf.x = M;
      pdf.y = y + h;
    };
    drawRow(head, true);
    for (const r of rows) drawRow(r, false);
    pdf.y += 10;
  };

  const block = (b: Block) => {
    switch (b.kind) {
      case "heading":
        space(textH(b.text, B, 11.5) + 30);
        pdf.font(B).fontSize(11.5).fillColor(PALETTE.text).text(t(b.text), M, pdf.y + 2, { width: CW });
        pdf.y += 4;
        return;
      case "text":
        space(textH(b.text, R, 10.5));
        pdf.font(R).fontSize(10.5).fillColor(b.muted ? PALETTE.muted : PALETTE.text).text(t(b.text), M, pdf.y, { width: CW, lineGap: 2 });
        pdf.y += 8;
        return;
      case "bullets":
        for (const item of b.items) {
          const h = textH(item, R, 10.5, CW - 14);
          space(h);
          const y = pdf.y;
          pdf.font(R).fontSize(10.5).fillColor(PALETTE.accent).text("•", M + 2, y);
          pdf.fillColor(PALETTE.text).text(t(item), M + 14, y, { width: CW - 14, lineGap: 2 });
          pdf.y += 3;
        }
        pdf.y += 5;
        return;
      case "facts": {
        const lw = 140;
        for (const [k, v] of b.rows) {
          const h = Math.max(textH(k, R, 10.5, lw), textH(v, B, 10.5, CW - lw));
          space(h);
          const y = pdf.y;
          pdf.font(R).fontSize(10.5).fillColor(PALETTE.muted).text(t(k), M, y, { width: lw - 8 });
          pdf.font(B).fontSize(10.5).fillColor(PALETTE.text).text(t(v), M + lw, y, { width: CW - lw });
          pdf.y = y + h + 5;
        }
        pdf.y += 6;
        return;
      }
      case "table":
        table(b.head, b.rows, b.right);
        return;
      case "chart": {
        const { svg, height } = chartSvg(b.chart);
        const h = (height / CHART_WIDTH) * CW;
        const capH = b.caption ? textH(b.caption, R, 9) + 4 : 0;
        space(h + capH + 8);
        pdf.image(svgToPng(svg, 2.5), M, pdf.y, { width: CW, height: h });
        pdf.y += h + 4;
        if (b.caption) pdf.font(R).fontSize(9).fillColor(PALETTE.muted).text(t(b.caption), M, pdf.y, { width: CW });
        pdf.y += 10;
        return;
      }
      case "status": {
        const lead = `${b.label}.  `;
        pdf.font(B).fontSize(11);
        const h = textH(lead + b.text, B, 11, CW - 34) + 20;
        space(h);
        const y = pdf.y;
        pdf.roundedRect(M, y, CW, h, 4).fill(TINT[b.rag]);
        pdf.rect(M, y, 5, h).fill(PALETTE[RAG_TONE[b.rag]]);
        pdf.font(B).fontSize(11).fillColor(PALETTE[RAG_TONE[b.rag]]).text(t(lead), M + 18, y + 10, { width: CW - 34, continued: true });
        pdf.font(R).fillColor(PALETTE.text).text(t(b.text));
        pdf.x = M;
        pdf.y = y + h + 12;
        return;
      }
    }
  };

  doc.sections.forEach((s, i) => {
    space(80);
    if (i > 0) pdf.y += 6;
    pdf.font(B).fontSize(15).fillColor(PALETTE.accent).text(t(s.title), M, pdf.y, { width: CW });
    pdf.y += 6;
    s.blocks.forEach((b, j) => {
      // A heading or one-line intro stays on the page with the start of what it introduces.
      const next = s.blocks[j + 1];
      if ((b.kind === "heading" || b.kind === "text") && next && next.kind !== "heading" && next.kind !== "text") space(textH(b.text, B, 11.5) + 70);
      block(b);
    });
  });

  // Footer on every page: project and title on the left, page x of y on the right.
  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    pdf.switchToPage(range.start + i);
    const y = PAGE.h - M + 8;
    pdf.page.margins.bottom = 0; // writing in the margin must not add a page
    pdf.font(R).fontSize(8.5).fillColor(PALETTE.muted);
    pdf.text(t(`${doc.project} · ${doc.title}`), M, y, { width: CW - 80, height: 12, lineBreak: false, ellipsis: true });
    pdf.text(`Page ${i + 1} of ${range.count}`, M + CW - 80, y, { width: 80, align: "right", lineBreak: false });
  }
  pdf.end();
  return finished;
}
