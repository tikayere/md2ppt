// Layout engine: decides WHERE things go, so src/render/pptxgenjs only has
// to decide HOW to draw them. `planSlide(slide, theme, geom)` returns
// `{ template, pages }` — `template` picks which slide-template module in
// the renderer handles this slide, `pages` is an array of per-output-slide
// geometry plans (more than one page means the slide will become more than
// one physical PPTX slide: pagination overflow for `flow`, or one page per
// step for `walkthrough`).
//
// This is a behavior-preserving extraction of what used to be inline in
// src/ppt/renderer.js (paginateBody/estimateElementHeight/the flow
// pagination loop/detectLayout's heuristics), plus new planning branches
// for the directive-driven templates (columns/grid/chart-bearing slides
// flow normally — chart is just another block type — and the semantic
// templates agenda/timeline/quiz/gallery/walkthrough).

export const CONTENT_Y = 1.25;
export const BOTTOM_MARGIN = 0.45;

// Per-line height estimates below (the 0.28/0.3/0.32 magic numbers) were
// tuned against PowerPoint's default single-line spacing (no explicit
// lineSpacingMultiple, effectively ~1.0). The renderer now sets an explicit
// `lineSpacingMultiple` from `theme.spacing.lineHeight` on wrapped text
// (paragraphs, lists, quotes, callouts — see src/render/pptxgenjs/blocks.js)
// so lines actually breathe instead of sitting default-cramped; this scales
// the height estimates to match so pagination doesn't undercount and let
// text run past its allotted box.
function lineScale(theme) {
  return theme?.spacing?.lineHeight || 1;
}

// Element types large enough that, when they're the last element in a slide
// section, should expand to fill whatever vertical room is left rather than
// sit at their bare minimum estimated size.
export const FILL_TYPES = new Set(["code", "mermaid", "diagram"]);

export function estimateElementHeight(el, w, theme) {
  switch (el.type) {
    case "paragraph": {
      const chars = (el.text || "").length;
      const charsPerLine = Math.max(20, Math.floor(w * 8.5));
      const lines = Math.max(1, Math.ceil(chars / charsPerLine));
      return lines * 0.28 * lineScale(theme) + 0.08;
    }
    case "list": {
      const items = el.items || [];
      const charsPerLine = Math.max(20, Math.floor(w * 8.5));
      let lines = 0;
      items.forEach((it) => {
        lines += Math.max(1, Math.ceil((it.text || "").length / charsPerLine));
      });
      return lines * 0.3 * lineScale(theme) + items.length * 0.04 + 0.1;
    }
    case "tasklist":
      return (el.items || []).length * 0.3 * lineScale(theme) + 0.1;
    case "code": {
      const lines = (el.code || "").split("\n").length;
      return lines * 0.2 + 0.45;
    }
    case "mermaid":
    case "diagram":
      return 2.5;
    case "table":
      return ((el.rows || []).length + 1) * (el.compact ? 0.26 : 0.32) + 0.1;
    case "image":
      return 2.2;
    case "quote": {
      const chars = (el.text || "").length;
      const charsPerLine = Math.max(20, Math.floor(w * 7));
      const lines = Math.max(1, Math.ceil(chars / charsPerLine));
      return Math.max(0.55, lines * 0.32 * lineScale(theme) + 0.2);
    }
    case "callout": {
      const chars = (el.text || "").length;
      const charsPerLine = Math.max(20, Math.floor(w * 8));
      const lines = Math.max(1, Math.ceil(chars / charsPerLine));
      return Math.max(0.55, lines * 0.3 * lineScale(theme) + 0.25);
    }
    case "math": {
      if (!el.display) return 0.35;
      const expr = el.expr || "";
      const rows = (expr.match(/\\\\/g) || []).length + 1;
      const isComplex = /\\frac|\\sum|\\int|\\prod|\\begin/.test(expr);
      return Math.min(2.2, 0.55 + rows * 0.35 + (isComplex ? 0.25 : 0));
    }
    case "heading":
      return 0.45;
    case "chart":
      return 3.2;
    case "video":
      return 3.0;
    default:
      return 0.4;
  }
}

// Pre-splits elements that can't be reasonably shrunk to fit one slide (long
// tables, long code listings, long lists) into per-slide-sized chunks, so
// the pagination loop below naturally gives each chunk its own "(cont.)"
// slide instead of overflowing past the slide edge.
export function paginateBody(body, sh, theme) {
  const contentH = sh - CONTENT_Y - BOTTOM_MARGIN;
  const out = [];

  for (const el of body) {
    if (el.type === "table" && el.rows.length) {
      const rowH = el.compact ? 0.26 : 0.32;
      const maxRows = Math.max(1, Math.floor(contentH / rowH) - 1);
      if (el.rows.length > maxRows) {
        for (let i = 0; i < el.rows.length; i += maxRows) {
          out.push({ ...el, rows: el.rows.slice(i, i + maxRows) });
        }
        continue;
      }
    }

    if (el.type === "code") {
      const lines = (el.code || "").split("\n");
      const minFont = 11;
      const approxLineH = minFont / 62;
      const maxLines = Math.max(4, Math.floor((contentH - 0.3) / approxLineH));
      if (lines.length > maxLines * 1.15) {
        for (let i = 0; i < lines.length; i += maxLines) {
          out.push({ ...el, code: lines.slice(i, i + maxLines).join("\n") });
        }
        continue;
      }
    }

    if ((el.type === "list" || el.type === "tasklist") && el.items.length) {
      const perItemH = 0.34;
      const maxItems = Math.max(3, Math.floor(contentH / perItemH));
      if (el.items.length > maxItems) {
        for (let i = 0; i < el.items.length; i += maxItems) {
          out.push({ ...el, items: el.items.slice(i, i + maxItems) });
        }
        continue;
      }
    }

    out.push(el);
  }

  return out;
}

// Top-to-bottom flow layout, paginated onto as many pages as needed.
// Returns `[{ placements: [{block,x,y,w,h}] }, ...]`.
export function planFlow(blocks, theme, geom) {
  const { sw, sh } = geom;
  let remaining = paginateBody(blocks, sh, theme);
  const pages = [];

  do {
    let currentY = CONTENT_Y;
    const placements = [];
    let consumed = 0;

    for (let i = 0; i < remaining.length; i++) {
      const el = remaining[i];
      const isLast = i === remaining.length - 1;
      const available = Math.max(0, sh - BOTTOM_MARGIN - currentY);
      const naturalH = estimateElementHeight(el, sw - 1, theme);
      const wantsFill = FILL_TYPES.has(el.type) && isLast;
      const elH = wantsFill ? available : naturalH;

      if (!wantsFill && currentY + elH > sh - BOTTOM_MARGIN && currentY > CONTENT_Y) break;
      if (available <= 0.15 && currentY > CONTENT_Y) break;

      const renderH = Math.min(elH, available);
      placements.push({ block: el, x: 0.5, y: currentY, w: sw - 1, h: renderH });
      currentY += renderH + 0.12;
      consumed++;
    }

    if (consumed === 0) {
      placements.push({
        block: remaining[0],
        x: 0.5,
        y: CONTENT_Y,
        w: sw - 1,
        h: sh - CONTENT_Y - BOTTOM_MARGIN,
      });
      consumed = 1;
    }

    pages.push({ placements });
    remaining = remaining.slice(consumed);
  } while (remaining.length > 0);

  return pages;
}

function planImageFull(geom) {
  const { sw, sh } = geom;
  return [{ placements: [{ x: 0, y: 0, w: sw, h: sh }] }];
}

function planImageLeft(slide, theme, geom) {
  const { sw, sh } = geom;
  const imgEl = slide.blocks.find((b) => b.type === "image");
  const others = slide.blocks.filter((b) => b.type !== "image");
  const imgW = sw * 0.45;
  const placements = [];

  if (imgEl) {
    placements.push({
      block: imgEl,
      isImage: true,
      x: 0.5,
      y: CONTENT_Y,
      w: imgW - 0.3,
      h: sh - CONTENT_Y - 0.4,
    });
  }

  let curY = CONTENT_Y;
  let consumed = 0;
  for (const el of others) {
    const available = sh - BOTTOM_MARGIN - curY;
    if (available < 0.2 && curY > CONTENT_Y) break;
    const h = Math.min(estimateElementHeight(el, sw * 0.5, theme), available);
    placements.push({ block: el, x: imgW + 0.3, y: curY, w: sw - imgW - 0.8, h });
    curY += h + 0.12;
    consumed++;
  }

  const pages = [{ placements }];
  const leftover = others.slice(consumed);
  if (leftover.length) {
    pages.push(...planFlow(leftover, theme, geom).map((p) => ({ ...p, isContinuation: true })));
  }
  return pages;
}

function planQuote(slide) {
  return [{ quote: slide.blocks.find((b) => b.type === "quote") || null }];
}

// `weights` (from ":::columns weights=\"2,1,1\"") lets a slide give one
// column more room than its siblings — a wide code column next to a narrow
// caption column, say — instead of every column always splitting the row
// evenly. Missing/short/non-positive entries fall back to weight 1 (an even
// share), so `weights` never has to name every column.
function resolveWeights(weights, n) {
  const out = new Array(n).fill(1);
  if (Array.isArray(weights)) {
    for (let i = 0; i < Math.min(n, weights.length); i++) {
      if (weights[i] > 0) out[i] = weights[i];
    }
  }
  return out;
}

function planColumns(block, theme, geom) {
  const { sw, sh } = geom;
  const n = Math.max(1, block.columns.length);
  const gutter = 0.3;
  const totalW = sw - 1 - gutter * (n - 1);
  const colWeights = resolveWeights(block.weights, n);
  const weightSum = colWeights.reduce((a, b) => a + b, 0);
  const colWidths = colWeights.map((wt) => (wt / weightSum) * totalW);
  const placements = [];

  let x = 0.5;
  block.columns.forEach((colBlocks, i) => {
    const colW = colWidths[i];
    let y = CONTENT_Y;
    for (const el of colBlocks) {
      const available = sh - BOTTOM_MARGIN - y;
      if (available <= 0.15) break;
      const h = Math.min(estimateElementHeight(el, colW, theme), available);
      placements.push({ block: el, x, y, w: colW, h, column: i });
      y += h + 0.12;
    }
    x += colW + gutter;
  });

  return [{ placements, columnCount: n }];
}

function planGrid(block, theme, geom) {
  const { sw, sh } = geom;
  const n = Math.max(1, block.items.length);
  const cols = block.cols || Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const gutter = 0.25;
  const cellH = (sh - CONTENT_Y - BOTTOM_MARGIN - gutter * (rows - 1)) / rows;

  // `weights` sizes columns (not rows) — a 2x2 grid can still give its left
  // column more width than its right, same idea as columns/weights above.
  const totalW = sw - 1 - gutter * (cols - 1);
  const colWeights = resolveWeights(block.weights, cols);
  const weightSum = colWeights.reduce((a, b) => a + b, 0);
  const colWidths = colWeights.map((wt) => (wt / weightSum) * totalW);
  const colX = [];
  let cx = 0.5;
  colWidths.forEach((cw) => {
    colX.push(cx);
    cx += cw + gutter;
  });

  const cells = block.items.map((itemBlocks, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    return {
      x: colX[col],
      y: CONTENT_Y + row * (cellH + gutter),
      w: colWidths[col],
      h: cellH,
      blocks: itemBlocks,
      index: idx,
    };
  });

  return [{ cells, cols, rows }];
}

function planGallery(data, geom) {
  const { sw, sh } = geom;
  const n = Math.max(1, data.images.length);
  const cols = data.cols || (n <= 2 ? n : Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  const gutter = 0.15;
  const cellW = (sw - 1 - gutter * (cols - 1)) / cols;
  const cellH = (sh - CONTENT_Y - BOTTOM_MARGIN - gutter * (rows - 1)) / rows;

  const placements = data.images.map((image, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    return {
      image,
      x: 0.5 + col * (cellW + gutter),
      y: CONTENT_Y + row * (cellH + gutter),
      w: cellW,
      h: cellH,
    };
  });

  return [{ placements, cols, rows }];
}

function planTimeline(data, geom) {
  const { sw, sh } = geom;
  const items = data.items.length ? data.items : [{ marker: "", text: "" }];
  const n = items.length;

  if (n <= 6) {
    const gutter = 0.2;
    const w = (sw - 1 - gutter * (n - 1)) / n;
    const placements = items.map((item, i) => ({
      item,
      x: 0.5 + i * (w + gutter),
      y: CONTENT_Y,
      w,
      h: sh - CONTENT_Y - BOTTOM_MARGIN,
    }));
    return [{ orientation: "horizontal", placements }];
  }

  const rowH = (sh - CONTENT_Y - BOTTOM_MARGIN) / n;
  const placements = items.map((item, i) => ({
    item,
    x: 0.5,
    y: CONTENT_Y + i * rowH,
    w: sw - 1,
    h: rowH,
  }));
  return [{ orientation: "vertical", placements }];
}

function planQuiz(data, geom) {
  const { sw, sh } = geom;
  const options = data.options.length ? data.options : [{ text: "", correct: false }];
  const questionY = sh * 0.14;
  const optionsY = sh * 0.44;
  const optH = Math.min(0.7, (sh - BOTTOM_MARGIN - optionsY) / options.length - 0.15);

  const placements = options.map((option, i) => ({
    option,
    x: 0.7,
    y: optionsY + i * (optH + 0.15),
    w: sw - 1.4,
    h: optH,
  }));

  return [{ questionY, questionH: optionsY - questionY - 0.2, placements }];
}

function planAgenda(data, geom) {
  const { sw, sh } = geom;
  const items = data.items.slice(0, 12);
  const itemH = Math.min(0.48, (sh - 1.3) / Math.max(1, items.length));
  const placements = items.map((item, i) => ({
    item,
    x: 0.5,
    y: 1.1 + i * itemH,
    w: sw - 1,
    h: itemH,
    index: i,
  }));
  return [{ placements }];
}

function planWalkthrough(data, geom) {
  const { sw, sh } = geom;
  return data.steps.map((step, i) => ({
    step,
    stepIndex: i,
    totalSteps: data.steps.length,
    lang: data.lang,
    code: data.code,
    placements: [{ x: 0.5, y: CONTENT_Y, w: sw - 1, h: sh - CONTENT_Y - BOTTOM_MARGIN }],
  }));
}

// A slide's generic (non-semantic) content shape: full-bleed image, image
// beside other content, a lone blockquote, or the default top-to-bottom flow.
function detectContentLayout(slide) {
  const types = slide.blocks.map((b) => b.type);
  if (types.length === 1 && types[0] === "image") return "image-full";
  if (types.includes("image") && types.length > 1) return "image-left";
  if (types.length === 1 && types[0] === "quote") return "quote";
  return "flow";
}

/**
 * @param {import('../ast/index.js').Slide} slide
 * @param {object} theme
 * @param {{sw: number, sh: number}} geom
 * @returns {{template: string, pages: object[]}}
 */
export function planSlide(slide, theme, geom) {
  if (slide.type === "title") {
    return {
      template: "title",
      pages: [{}],
      bodyPages: slide.blocks.length ? planFlow(slide.blocks, theme, geom) : [],
    };
  }

  if (slide.type === "section") {
    return { template: "section", pages: [{}] };
  }

  switch (slide.semanticType) {
    case "agenda":
      return { template: "agenda", pages: planAgenda(slide.semanticData, geom) };
    case "timeline":
      return { template: "timeline", pages: planTimeline(slide.semanticData, geom) };
    case "quiz":
      return { template: "quiz", pages: planQuiz(slide.semanticData, geom) };
    case "gallery":
      return { template: "gallery", pages: planGallery(slide.semanticData, geom) };
    case "walkthrough":
      return { template: "walkthrough", pages: planWalkthrough(slide.semanticData, geom) };
    case "columns":
      return { template: "columns", pages: planColumns(slide.semanticData, theme, geom) };
    case "grid":
      return { template: "grid", pages: planGrid(slide.semanticData, theme, geom) };
    default:
      break;
  }

  if (slide.blocks.length === 0) {
    return { template: "section", pages: [{}] };
  }

  const contentLayout = detectContentLayout(slide);
  switch (contentLayout) {
    case "image-full":
      return { template: "image-full", pages: planImageFull(geom) };
    case "image-left":
      return { template: "image-left", pages: planImageLeft(slide, theme, geom) };
    case "quote":
      return { template: "quote", pages: planQuote(slide) };
    default:
      return { template: "flow", pages: planFlow(slide.blocks, theme, geom) };
  }
}
