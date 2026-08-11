// Block-drawers: given a Block AST node (see src/ast/index.js) and a
// {x,y,w,h} rect from the layout engine, draws it onto a pptxgenjs slide.
// Pure "how to draw", no layout decisions — those were already made by
// src/layout before this module is ever called.

import path from "path";
import { renderDiagramBlock } from "../../plugins/index.js";
import { renderLatexToPng } from "../../latex/index.js";
import { highlightCode, SYNTAX_DARK, SYNTAX_LIGHT } from "../../syntax/index.js";
import { fetchImageBase64 } from "../../utils/images.js";
import { logger } from "../../utils/logger.js";
import { isDarkHex } from "../../utils/color.js";
import { htmlToRuns } from "./runs.js";

// The syntax palette has to match the code block's *own* card color
// (theme.colors.codeBackground), not the slide background — every built-in
// theme except `dark` draws code on a light card even though the slide
// itself may not be light everywhere (e.g. a title slide), so this can't
// just key off theme.colors.background.
function syntaxPalette(theme) {
  return isDarkHex(theme.colors.codeBackground) ? SYNTAX_DARK : SYNTAX_LIGHT;
}

// Shared "inline code pill" styling — tinted background + accent-colored
// text, so `` `inline code` `` reads as code at a glance instead of just
// switching font (see runs.js's htmlToRuns `codeStyle` param).
function inlineCodeStyle(theme) {
  return { fontFace: theme.fonts.code, color: theme.colors.accent, highlight: theme.colors.codeBackground };
}

export async function renderBlock(ctx, s, el, x, y, w, h, opts = {}) {
  switch (el.type) {
    case "paragraph":
      return renderParagraph(ctx, s, el, x, y, w, h);
    case "list":
      return renderList(ctx, s, el, x, y, w, h);
    case "tasklist":
      return renderTaskList(ctx, s, el, x, y, w, h);
    case "heading":
      return renderHeading(ctx, s, el, x, y, w, h);
    case "code":
      return renderCodeBlock(ctx, s, el, x, y, w, h, opts);
    case "mermaid":
    case "diagram":
      return renderDiagramElement(ctx, s, el, x, y, w, h);
    case "table":
      return renderTableElement(ctx, s, el, x, y, w);
    case "image":
      return renderImageElement(ctx, s, el, x, y, w, h);
    case "quote":
      return renderQuoteElement(ctx, s, el, x, y, w, h);
    case "callout":
      return renderCalloutElement(ctx, s, el, x, y, w, h);
    case "math":
      return renderMathElement(ctx, s, el, x, y, w, h);
    case "chart":
      return renderChartElement(ctx, s, el, x, y, w, h);
    case "video":
      return renderVideoElement(ctx, s, el, x, y, w, h);
  }
}

function renderParagraph(ctx, s, el, x, y, w, h) {
  const { theme } = ctx;
  const runs = htmlToRuns(el.html || el.text || "", { color: theme.colors.body }, inlineCodeStyle(theme));
  s.addText(runs, {
    x, y, w, h: Math.max(h, 0.3),
    fontSize: theme.sizes.contentSlide.body,
    fontFace: theme.fonts.body,
    lineSpacingMultiple: theme.spacing.lineHeight,
    wrap: true,
    valign: "top",
  });
}

// Nesting depth 0/1/2+ each gets its own glyph (dot / hollow dot / dash) so a
// sub-bullet reads as visually subordinate at a glance, the same convention
// most slide software uses — rather than every level sharing one glyph and
// leaning on indentation alone to show hierarchy.
const BULLET_GLYPHS = ["2022", "25E6", "2013"]; // •, ◦, –

function listItemBullet(item) {
  if (item.ordered) return { type: "number", indent: 16 };
  // NOTE: deliberately no `type: "bullet"` here — pptxgenjs's own dispatch
  // (genXmlParagraphProperties) only special-cases `type === "number"`;
  // anything else set for `type` short-circuits before it ever looks at
  // `characterCode`, silently dropping the bullet glyph entirely. Bullet is
  // the default when `type` is omitted, so leaving it out is what actually
  // makes `characterCode` take effect.
  const level = Math.min(item.indent || 0, BULLET_GLYPHS.length - 1);
  return { characterCode: BULLET_GLYPHS[level], indent: 16 };
}

function renderList(ctx, s, el, x, y, w, h) {
  const { theme } = ctx;
  if (!el.items || el.items.length === 0) return;

  const runs = [];
  el.items.forEach((item, i) => {
    const level = item.indent || 0;
    // Sub-items read as "detail" rather than peers of the top-level point:
    // a touch smaller, and grouped tighter with the item above them instead
    // of getting the same breathing room as a new top-level point.
    const fontSize = level === 0 ? theme.sizes.contentSlide.body : Math.round(theme.sizes.contentSlide.body * 0.92);
    const itemRuns = htmlToRuns(
      item.html || item.text || "",
      { fontSize, color: theme.colors.body },
      inlineCodeStyle(theme),
    );
    itemRuns.forEach((run, ri) => {
      const options = { ...run.options };
      if (ri === 0) {
        options.bullet = listItemBullet(item);
        options.indentLevel = level;
        options.paraSpaceBefore = i === 0 ? 0 : level === 0 ? 8 : 3;
        options.paraSpaceAfter = 2;
      }
      if (ri === itemRuns.length - 1) {
        options.breakLine = i < el.items.length - 1;
      }
      runs.push({ text: run.text, options });
    });
  });

  s.addText(runs, {
    x, y, w, h: Math.max(h, 0.4),
    fontFace: theme.fonts.body,
    lineSpacingMultiple: theme.spacing.lineHeight,
    valign: "top",
  });
}

function renderTaskList(ctx, s, el, x, y, w, h) {
  const { theme } = ctx;
  if (!el.items || el.items.length === 0) return;

  const runs = el.items.map((item, i) => ({
    text: `${item.checked ? "☑" : "☐"}  ${item.text}`,
    options: {
      fontSize: theme.sizes.contentSlide.body,
      color: item.checked ? theme.colors.muted : theme.colors.body,
      strike: item.checked,
      breakLine: i < el.items.length - 1,
      paraSpaceBefore: i === 0 ? 0 : 6,
      paraSpaceAfter: 2,
    },
  }));

  s.addText(runs, {
    x, y, w, h: Math.max(h, 0.4),
    fontFace: theme.fonts.body,
    lineSpacingMultiple: theme.spacing.lineHeight,
    valign: "top",
  });
}

function renderHeading(ctx, s, el, x, y, w, h) {
  const { theme } = ctx;
  s.addText(el.text, {
    x, y, w, h: Math.min(0.45, h),
    fontSize: el.level === 2 ? 18 : el.level === 3 ? 15 : 13,
    fontFace: theme.fonts.title,
    color: theme.colors.accent,
    bold: true,
  });
}

// `opts.highlight = {from, to}` (1-indexed source line numbers) draws a
// tinted rectangle behind that line range and dims every other line's
// syntax-highlight color to `theme.colors.muted` — used by the code
// walkthrough template (src/render/pptxgenjs/semanticSlides.js) to narrate
// through a snippet one step at a time.
function renderCodeBlock(ctx, s, el, x, y, w, h, opts = {}) {
  const { pres, theme } = ctx;
  const boxH = Math.max(h, 0.5);

  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x, y, w, h: boxH,
    fill: { color: theme.colors.codeBackground },
    line: { color: theme.colors.codeBorder, width: 1 },
    shadow: { type: "outer", color: "000000", opacity: 0.14, blur: 5, offset: 1.5, angle: 90 },
    rectRadius: 0.05,
  });

  const dotColors = ["ED6A5E", "F4BF4F", "61C454"];
  dotColors.forEach((color, i) => {
    s.addShape(pres.shapes.OVAL, {
      x: x + 0.15 + i * 0.2, y: y + 0.12, w: 0.1, h: 0.1,
      fill: { color }, line: { color },
    });
  });

  if (el.lang && el.lang !== "text") {
    s.addText(el.lang.toUpperCase(), {
      x: x + w - 1, y: y + 0.08, w: 0.9, h: 0.22,
      fontSize: 9, fontFace: theme.fonts.code, color: theme.colors.muted, align: "right",
    });
  }

  const chromeH = 0.32;
  const codeLines = (el.code || "").split("\n");
  const availableH = Math.max(boxH - chromeH - 0.1, 0.3);
  const baseSize = theme.sizes.code;
  const approxLineH = baseSize / 56;
  const maxLines = Math.max(1, Math.floor(availableH / approxLineH));
  const fontSize = codeLines.length > maxLines ? Math.max(9, Math.floor((baseSize * maxLines) / codeLines.length)) : baseSize;

  if (opts.highlight) {
    const { from, to } = opts.highlight;
    const lineH = fontSize / 56;
    const rectY = y + chromeH + Math.max(0, from - 1) * lineH - 0.02;
    const rectH = (Math.min(to, codeLines.length) - Math.max(1, from) + 1) * lineH + 0.04;
    s.addShape(pres.shapes.RECTANGLE, {
      x: x + 0.1, y: rectY, w: w - 0.2, h: Math.max(rectH, lineH),
      fill: { color: theme.colors.accent, transparency: 82 },
      line: { color: theme.colors.accent, width: 0.75 },
    });
  }

  const tokens = highlightCode(el.code || "", el.lang, syntaxPalette(theme));
  const runs = [];
  let lineNo = 1;
  tokens.forEach((tok) => {
    const tokLines = tok.text.split("\n");
    tokLines.forEach((line, i) => {
      const dimmed = opts.highlight && (lineNo < opts.highlight.from || lineNo > opts.highlight.to);
      if (line.length > 0) {
        runs.push({
          text: line,
          options: { color: dimmed ? theme.colors.muted : tok.color || theme.colors.body, breakLine: false },
        });
      }
      if (i < tokLines.length - 1) {
        if (runs.length > 0) runs[runs.length - 1].options.breakLine = true;
        else runs.push({ text: "", options: { breakLine: true } });
        lineNo++;
      }
    });
  });
  if (runs.length === 0) runs.push({ text: el.code || "", options: { color: theme.colors.body } });

  s.addText(runs, {
    x: x + 0.15, y: y + chromeH, w: w - 0.3, h: availableH,
    fontSize, fontFace: theme.fonts.code, valign: "top",
  });
}

async function renderDiagramElement(ctx, s, el, x, y, w, h) {
  const { pres, theme } = ctx;
  let imgData;
  try {
    imgData = await renderDiagramBlock(el, theme);
  } catch (err) {
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x, y, w, h: Math.max(h, 0.5),
      fill: { color: theme.colors.calloutWarning },
      line: { color: theme.colors.calloutWarningBorder, width: 1 },
      rectRadius: 0.05,
    });
    s.addText(`Diagram: ${el.code.split("\n")[0]}`, {
      x: x + 0.2, y: y + 0.1, w: w - 0.4, h: Math.max(h - 0.2, 0.3),
      fontSize: 13, fontFace: theme.fonts.code, color: theme.colors.body,
    });
    return;
  }

  s.addImage({ data: imgData, x, y, w, h: Math.max(h, 0.5), sizing: { type: "contain", w, h: Math.max(h, 0.5) } });
}

function computeColWidths(el, totalW) {
  const colCount = el.headers.length;
  const lens = new Array(colCount).fill(1);
  el.headers.forEach((hd, i) => { lens[i] = Math.max(lens[i], (hd.text || "").length); });
  el.rows.forEach((row) => row.forEach((cell, i) => {
    if (i < colCount) lens[i] = Math.max(lens[i], (cell.text || "").length);
  }));
  const totalLen = lens.reduce((a, b) => a + b, 0);
  const minW = totalW * 0.09;
  const raw = lens.map((len) => Math.max(minW, (len / totalLen) * totalW));
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((cw) => (cw / sum) * totalW);
}

function tableCellText(cell, runOptions) {
  if (cell.runs && cell.runs.length > 1) {
    return cell.runs.map((r) => ({ text: r.text, options: { ...runOptions, ...r.options } }));
  }
  return cell.text;
}

// `:::table compact zebra=false` (see src/parser/index.js's "table"
// directive case) tightens row height/type size for a table with more rows
// than the theme default comfortably fits, and/or turns off the
// alternating-row tint for a flatter look. Plain "| a | b |" GFM tables
// (the vast majority) get neither flag and render exactly as before.
function renderTableElement(ctx, s, el, x, y, w) {
  const { pres, theme } = ctx;
  const colWidths = computeColWidths(el, w);
  const aligns = el.aligns || [];
  const compact = !!el.compact;
  const zebraOn = el.zebra !== false;
  const rowH = compact ? 0.26 : 0.32;
  const fontSize = compact ? Math.max(9, theme.sizes.table - 1) : theme.sizes.table;
  const totalH = rowH * (el.rows.length + 1);

  // A faint backdrop card, same "elevated surface" language as code blocks
  // and callouts (see renderCodeBlock/renderCalloutElement above) — makes
  // the table read as one cohesive unit on the slide instead of borderless
  // gridlines floating directly on the slide background.
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x: x - 0.06, y: y - 0.06, w: w + 0.12, h: totalH + 0.12,
    fill: { color: theme.colors.background },
    line: { color: theme.colors.tableBorder, width: 0.75 },
    shadow: { type: "outer", color: "000000", opacity: 0.12, blur: 4, offset: 1, angle: 90 },
    rectRadius: 0.04,
  });

  const headerRow = el.headers.map((hd, i) => ({
    text: hd.text,
    options: {
      fill: { color: theme.colors.tableHeader },
      color: theme.colors.tableHeaderText,
      bold: true,
      fontSize,
      fontFace: theme.fonts.body,
      align: aligns[i] || "center",
      valign: "middle",
    },
  }));

  const dataRows = el.rows.map((row, ri) => {
    const runOptions = { color: theme.colors.body, fontSize, fontFace: theme.fonts.body };
    const rowFill = zebraOn && ri % 2 !== 0 ? theme.colors.tableAlt : theme.colors.background;
    return row.map((cell, i) => ({
      text: tableCellText(cell, runOptions),
      options: {
        ...runOptions,
        fill: { color: rowFill },
        align: aligns[i] || "left",
        valign: "middle",
      },
    }));
  });

  s.addTable([headerRow, ...dataRows], {
    x, y, w,
    colW: colWidths,
    border: { pt: 0.5, color: theme.colors.tableBorder },
    rowH,
  });
}

async function renderImageElement(ctx, s, el, x, y, w, h) {
  try {
    const data = await fetchImageBase64(el.src, ctx.config.basePath);
    const avH = Math.min(h, 2.5);
    s.addImage({ data, x, y, w, h: avH, sizing: { type: "contain", w, h: avH }, altText: el.alt || "" });
    if (el.alt) {
      s.addText(el.alt, {
        x, y: y + avH + 0.05, w, h: 0.25,
        fontSize: 10, fontFace: ctx.theme.fonts.body, color: ctx.theme.colors.muted, align: "center", italic: true,
      });
    }
  } catch (err) {
    logger.warn(`Could not load image "${el.src}": ${err.message}`);
  }
}

function renderQuoteElement(ctx, s, el, x, y, w, h) {
  const { pres, theme } = ctx;

  s.addShape(pres.shapes.RECTANGLE, {
    x, y, w: 0.05, h: Math.max(h, 0.5),
    fill: { color: theme.colors.quoteBorder },
    line: { color: theme.colors.quoteBorder },
  });

  const runs = htmlToRuns(el.html || el.text || "", { italic: true, color: theme.colors.body }, inlineCodeStyle(theme));
  s.addText(runs, {
    x: x + 0.18, y, w: w - 0.2, h: Math.max(h, 0.4),
    fontSize: theme.sizes.contentSlide.body,
    fontFace: theme.fonts.body,
    lineSpacingMultiple: theme.spacing.lineHeight,
    wrap: true,
    valign: "middle",
  });
}

function renderCalloutElement(ctx, s, el, x, y, w, h) {
  const { pres, theme } = ctx;

  const typeMap = {
    info: { bg: theme.colors.calloutInfo, border: theme.colors.calloutInfoBorder, icon: "ℹ" },
    warning: { bg: theme.colors.calloutWarning, border: theme.colors.calloutWarningBorder, icon: "⚠" },
    success: { bg: theme.colors.calloutSuccess, border: theme.colors.calloutSuccessBorder, icon: "✓" },
    danger: { bg: theme.colors.calloutDanger, border: theme.colors.calloutDangerBorder, icon: "✕" },
  };

  const style = typeMap[el.calloutType] || typeMap.info;
  const ch = Math.max(h, 0.55);

  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x, y, w, h: ch,
    fill: { color: style.bg },
    line: { color: style.border, width: 1.5 },
    shadow: { type: "outer", color: "000000", opacity: 0.1, blur: 4, offset: 1, angle: 90 },
    rectRadius: 0.06,
  });

  const bodyRuns = htmlToRuns(el.html || el.text || "", { color: theme.colors.body, fontSize: theme.sizes.contentSlide.body }, theme.fonts.code);

  s.addText(
    [{ text: `${style.icon}  `, options: { bold: true, color: style.border, fontSize: 14 } }, ...bodyRuns],
    {
      x: x + 0.15, y: y + 0.07, w: w - 0.3, h: ch - 0.14,
      fontFace: theme.fonts.body,
      lineSpacingMultiple: theme.spacing.lineHeight,
      wrap: true,
      valign: "top",
    },
  );
}

async function renderMathElement(ctx, s, el, x, y, w, h) {
  const { theme } = ctx;
  const boxH = Math.max(h, el.display ? 0.9 : 0.4);

  try {
    const { dataUri } = await renderLatexToPng(el.expr || "", {
      display: !!el.display,
      color: `#${theme.colors.body}`,
    });
    s.addImage({ data: dataUri, x, y, w, h: boxH, sizing: { type: "contain", w, h: boxH } });
    return;
  } catch {
    // renderLatexToPng has its own internal error-placeholder path; this is
    // a last-resort safety net so one bad formula can't crash the export.
  }

  s.addText(el.expr || "", {
    x, y, w, h: Math.max(h, 0.3),
    fontSize: theme.sizes.contentSlide.body,
    fontFace: theme.fonts.code,
    color: theme.colors.body,
  });
}

// Native PPTX chart (editable in PowerPoint, not a rasterized image) — the
// ":::chart" directive's whole reason for existing over just pasting a
// screenshot of a spreadsheet chart.
function renderChartElement(ctx, s, el, x, y, w, h) {
  const { pres, theme } = ctx;
  const typeMap = {
    bar: pres.charts.BAR,
    column: pres.charts.BAR,
    line: pres.charts.LINE,
    pie: pres.charts.PIE,
    doughnut: pres.charts.DOUGHNUT,
    area: pres.charts.AREA,
  };
  const chartType = typeMap[el.chartType] || pres.charts.BAR;
  const palette = [theme.colors.accent, theme.colors.muted, theme.colors.title, theme.colors.accentLight].map((c) => c.replace("#", ""));

  if (!el.series || el.series.length === 0) return;

  const isSingleSeries = el.chartType === "pie" || el.chartType === "doughnut";
  const data = isSingleSeries ? [el.series[0]] : el.series;

  s.addChart(chartType, data, {
    x, y, w, h: Math.max(h, 1.5),
    chartColors: data[0]?.labels?.map((_, i) => palette[i % palette.length]) || palette,
    showLegend: !isSingleSeries && el.series.length > 1,
    legendColor: theme.colors.body,
    showTitle: !!el.title,
    title: el.title || "",
    titleColor: theme.colors.title,
    titleFontFace: theme.fonts.title,
    catAxisLabelColor: theme.colors.muted,
    catAxisLabelFontFace: theme.fonts.body,
    valAxisLabelColor: theme.colors.muted,
    valAxisLabelFontFace: theme.fonts.body,
    dataLabelColor: theme.colors.body,
    dataLabelFontFace: theme.fonts.body,
  });
}

// Local video files embed as real media; a YouTube URL embeds as an
// "online" video pptxgenjs links to rather than downloads.
function renderVideoElement(ctx, s, el, x, y, w, h) {
  if (el.youtube) {
    s.addMedia({ type: "online", link: el.src, x, y, w, h: Math.max(h, 2) });
    return;
  }
  try {
    const resolved = path.isAbsolute(el.src) ? el.src : path.join(ctx.config.basePath || process.cwd(), el.src);
    s.addMedia({ type: "video", path: resolved, x, y, w, h: Math.max(h, 2) });
  } catch (err) {
    logger.warn(`Could not embed video "${el.src}": ${err.message}`);
  }
}

export { renderCodeBlock };
