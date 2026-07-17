// Core PPT renderer: takes parsed slide objects and builds a pptxgenjs presentation

import path from 'path';
import PptxGenJS from 'pptxgenjs';
import { renderMermaid } from '../diagrams/index.js';
import { renderLatexToPng } from '../latex/index.js';
import { highlightCode } from '../syntax/index.js';
import { fetchImageBase64 } from '../utils/images.js';
import { logger } from '../utils/logger.js';

const W = 10;      // Slide width inches (16:9)
const H = 5.625;   // Slide height inches (16:9)
const W_WIDE = 13.33;
const H_WIDE = 7.5;

const CONTENT_Y = 1.25;
const BOTTOM_MARGIN = 0.45;

// Element types large enough that, when they're the last element in a slide
// section, should expand to fill whatever vertical room is left rather than
// sit at their bare minimum estimated size (a diagram or code block looks
// better filling the slide than floating in a small box with dead space
// below it).
const FILL_TYPES = new Set(['code', 'mermaid']);

export async function renderPresentation(slides, theme, config = {}) {
  const pres = new PptxGenJS();

  const layout = config.layout === 'standard' ? 'LAYOUT_4x3' :
                 config.layout === 'wide' ? 'LAYOUT_WIDE' : 'LAYOUT_16x9';
  pres.layout = layout;
  pres.title = config.title || 'Presentation';
  pres.author = config.author || 'md2ppt';

  const sw = layout === 'LAYOUT_WIDE' ? W_WIDE : W;
  const sh = layout === 'LAYOUT_4x3' ? 7.5 : H;
  const ctx = { pres, theme, config, sw, sh, mermaidOptions: buildMermaidOptions(theme) };

  if (config.logo) {
    try {
      // Unlike images referenced *inside* the markdown (which resolve
      // relative to the input file, via config.basePath), --logo/config.logo
      // is a CLI-style path — resolve it relative to the current working
      // directory the command was invoked from, matching normal CLI flag
      // conventions (and remote https:// logos still work unchanged).
      const logoRef = /^https?:\/\//.test(config.logo)
        ? config.logo
        : path.resolve(process.cwd(), config.logo);
      ctx.logoDataUri = await fetchImageBase64(logoRef, '');
    } catch (err) {
      logger.warn(`Could not load logo "${config.logo}": ${err.message}`);
    }
  }

  // Generate TOC slide if requested
  if (config.toc) {
    const headings = slides
      .filter(s => s.title && s.type !== 'title')
      .map(s => s.title);
    if (headings.length > 0) {
      await renderAgendaSlide(ctx, headings);
    }
  }

  for (const slide of slides) {
    await renderSlide(ctx, slide);
  }

  return pres;
}

async function renderSlide(ctx, slide) {
  switch (slide.type) {
    case 'title':   return renderTitleSlide(ctx, slide);
    case 'section': return renderSectionSlide(ctx, slide);
    default:        return renderContentSlide(ctx, slide);
  }
}

// ── Title Slide ──────────────────────────────────────────────────────────────
async function renderTitleSlide(ctx, slide) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide();

  s.background = { color: theme.colors.titleSlideBackground };

  // Centered title
  s.addText(slide.title || 'Untitled', {
    x: 0.8, y: sh * 0.28, w: sw - 1.6, h: 1.5,
    fontSize: theme.sizes.titleSlide.title,
    fontFace: theme.fonts.title,
    color: theme.colors.white,
    bold: true,
    align: 'center',
    valign: 'middle',
    wrap: true,
  });

  if (slide.subtitle) {
    const runs = htmlToRuns(slide.subtitle, { color: theme.colors.white }, theme.fonts.code);
    s.addText(runs, {
      x: 0.8, y: sh * 0.56, w: sw - 1.6, h: 0.8,
      fontSize: theme.sizes.titleSlide.subtitle,
      fontFace: theme.fonts.body,
      align: 'center',
      valign: 'middle',
      transparency: 20,
    });
  }

  // Date / author line at bottom
  const meta = [ctx.config.author, ctx.config.date].filter(Boolean).join(' · ');
  if (meta) {
    s.addText(meta, {
      x: 0.8, y: sh - 0.7, w: sw - 1.6, h: 0.4,
      fontSize: 11,
      fontFace: theme.fonts.body,
      color: theme.colors.white,
      align: 'center',
      transparency: 40,
    });
  }

  addLogo(ctx, s);
  if (slide.notes) s.addNotes(slide.notes);

  // The title slide is always slide.index === 0 with a leading "# Heading" —
  // but if that same first slide also has body content below its title/
  // subtitle (anything beyond a "## subtitle" line), it still needs to be
  // rendered *somewhere*. The title-slide layout itself has no room for a
  // bullet list or table, so it spills onto its own flow slide right after,
  // the same way image-left overflow does — otherwise that content just
  // silently vanishes.
  if (slide.body && slide.body.length) {
    await renderFlowSlide(ctx, { title: slide.title, body: slide.body, notes: null });
  }
}

// ── Section Slide ─────────────────────────────────────────────────────────────
async function renderSectionSlide(ctx, slide) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide();

  // Tinted accent background (no stripe — use a centered card instead)
  s.background = { color: theme.colors.titleSlideBackground };

  // Large section number / decorative circle behind title
  s.addShape(pres.shapes.OVAL, {
    x: sw * 0.6, y: -sh * 0.3, w: sh * 1.2, h: sh * 1.2,
    fill: { color: 'FFFFFF', transparency: 93 },
    line: { color: 'FFFFFF', transparency: 93 },
  });

  s.addText(slide.title || '', {
    x: 0.7, y: sh * 0.28, w: sw * 0.82, h: 1.4,
    fontSize: theme.sizes.sectionSlide.title,
    fontFace: theme.fonts.title,
    color: theme.colors.white,
    bold: true,
    valign: 'middle',
    wrap: true,
  });

  if (slide.subtitle) {
    const runs = htmlToRuns(slide.subtitle, { color: theme.colors.white }, theme.fonts.code);
    s.addText(runs, {
      x: 0.7, y: sh * 0.62, w: sw * 0.72, h: 0.6,
      fontSize: theme.sizes.sectionSlide.subtitle,
      fontFace: theme.fonts.body,
      valign: 'middle',
      transparency: 25,
    });
  }

  addChrome(ctx, s);
  if (slide.notes) s.addNotes(slide.notes);
}

// ── Agenda Slide ──────────────────────────────────────────────────────────────
async function renderAgendaSlide(ctx, headings) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide();
  s.background = { color: theme.colors.background };

  s.addText('Agenda', {
    x: 0.5, y: 0.35, w: sw - 1, h: 0.7,
    fontSize: theme.sizes.contentSlide.title,
    fontFace: theme.fonts.title,
    color: theme.colors.title,
    bold: true,
  });

  const items = headings.slice(0, 10);
  const itemH = Math.min(0.48, (sh - 1.3) / items.length);

  items.forEach((h, i) => {
    // Alternating subtle background
    if (i % 2 === 0) {
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
        x: 0.5, y: 1.1 + i * itemH, w: sw - 1, h: itemH,
        fill: { color: theme.colors.accentLight },
        line: { color: theme.colors.accentLight },
        rectRadius: 0.04,
      });
    }
    s.addText([
      { text: `${String(i + 1).padStart(2, '0')}`, options: { color: theme.colors.accent, bold: true, fontSize: 14 } },
      { text: `  ${h}`, options: { color: theme.colors.body, fontSize: 15 } },
    ], {
      x: 0.7, y: 1.1 + i * itemH, w: sw - 1.2, h: itemH,
      fontFace: theme.fonts.body,
      valign: 'middle',
    });
  });

  addChrome(ctx, s);
}

// ── Content Slide ─────────────────────────────────────────────────────────────
async function renderContentSlide(ctx, slide) {
  const layout = slide.layout || 'flow';

  switch (layout) {
    case 'image-full': return renderImageFullSlide(ctx, slide);
    case 'image-left': return renderImageLeftSlide(ctx, slide);
    case 'quote':       return renderQuoteSlide(ctx, slide);
    default:            return renderFlowSlide(ctx, slide);
  }
}

// ── Flow layout (bullets / code / diagrams / tables / any mix) ───────────────
//
// Handles every "normal" content slide by laying its elements out top to
// bottom in source order. Two things this fixes over the layout-specific
// functions it replaces:
//   1. A slide whose body mixes types (e.g. an intro paragraph followed by
//      a mermaid diagram) used to only render whichever ONE element matched
//      its detected layout (`slide.body.find(e => e.type === 'mermaid')`),
//      silently dropping every other element in the body. This renders all
//      of them, in order.
//   2. Content that didn't fit used to be silently truncated
//      (`if (...) break`, discarding the rest of `slide.body`). This now
//      spills onto an automatically generated "(cont.)" slide instead of
//      disappearing.
async function renderFlowSlide(ctx, slide, opts = {}) {
  const { theme, sw, sh } = ctx;
  const partOffset = opts.partOffset || 0;
  let remaining = paginateBody(slide.body, sh, theme);
  let part = 0;

  do {
    const s = ctx.pres.addSlide();
    s.background = { color: theme.colors.background };
    addSlideTitle(ctx, s, continuedTitle(slide.title, part + partOffset));

    let currentY = CONTENT_Y;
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
      await renderElement(ctx, s, el, 0.5, currentY, sw - 1, renderH);
      currentY += renderH + 0.12;
      consumed++;
    }

    if (consumed === 0) {
      // A single element too tall for an empty slide — render it anyway
      // (best effort) so we always make forward progress and never loop
      // forever on one oversized element.
      await renderElement(ctx, s, remaining[0], 0.5, CONTENT_Y, sw - 1, sh - CONTENT_Y - BOTTOM_MARGIN);
      consumed = 1;
    }

    addChrome(ctx, s);
    if (part === 0 && partOffset === 0 && slide.notes) s.addNotes(slide.notes);

    remaining = remaining.slice(consumed);
    part++;
  } while (remaining.length > 0);
}

// Pre-splits elements that can't be reasonably shrunk to fit one slide (long
// tables, long code listings) into per-slide-sized chunks, so the
// pagination loop above naturally gives each chunk its own "(cont.)" slide
// instead of overflowing past the slide edge or squeezing code down to an
// unreadable font size.
function paginateBody(body, sh, theme) {
  const contentH = sh - CONTENT_Y - BOTTOM_MARGIN;
  const out = [];

  for (const el of body) {
    if (el.type === 'table' && el.rows.length) {
      const rowH = 0.32;
      const maxRows = Math.max(1, Math.floor(contentH / rowH) - 1);
      if (el.rows.length > maxRows) {
        for (let i = 0; i < el.rows.length; i += maxRows) {
          out.push({ ...el, rows: el.rows.slice(i, i + maxRows) });
        }
        continue;
      }
    }

    if (el.type === 'code') {
      const lines = (el.code || '').split('\n');
      const minFont = 11;
      const approxLineH = minFont / 62; // inches/line at the smallest readable size
      const maxLines = Math.max(4, Math.floor((contentH - 0.3) / approxLineH));
      // Only split if even shrinking to the minimum font in renderCodeBlock
      // would still overflow noticeably — a modest overflow just shrinks.
      if (lines.length > maxLines * 1.15) {
        for (let i = 0; i < lines.length; i += maxLines) {
          out.push({ ...el, code: lines.slice(i, i + maxLines).join('\n') });
        }
        continue;
      }
    }

    // A list is one atomic element (all its items grouped together, so
    // ordered-list numbering stays correct — see parseList/splitBlocks) —
    // but that means a single long list needs its OWN pre-split here, same
    // as tables/code above, or it just overflows uncapped since the flow
    // pagination loop can only place/defer whole elements, never split one.
    if ((el.type === 'list' || el.type === 'tasklist') && el.items.length) {
      const perItemH = 0.34; // matches estimateElementHeight's per-item constants below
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

function continuedTitle(title, part) {
  if (!title) return title;
  return part > 0 ? `${title} (cont.)` : title;
}

// ── Quote Layout ──────────────────────────────────────────────────────────────
async function renderQuoteSlide(ctx, slide) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide();
  s.background = { color: theme.colors.accentLight };

  // Large quote mark
  s.addText('“', {
    x: 0.3, y: 0.1, w: 1.5, h: 1.5,
    fontSize: 120,
    fontFace: theme.fonts.title,
    color: theme.colors.accent,
    transparency: 30,
  });

  const quote = slide.body.find(e => e.type === 'quote');
  if (quote) {
    s.addText(quote.text, {
      x: 0.7, y: sh * 0.2, w: sw - 1.4, h: sh * 0.55,
      fontSize: 22,
      fontFace: theme.fonts.body,
      color: theme.colors.body,
      italic: true,
      align: 'center',
      valign: 'middle',
      wrap: true,
    });
  }

  if (slide.title) {
    s.addText(`— ${slide.title}`, {
      x: 0.7, y: sh * 0.78, w: sw - 1.4, h: 0.5,
      fontSize: 14,
      fontFace: theme.fonts.body,
      color: theme.colors.muted,
      align: 'center',
    });
  }

  addChrome(ctx, s);
  if (slide.notes) s.addNotes(slide.notes);
}

// ── Image Full Layout ─────────────────────────────────────────────────────────
async function renderImageFullSlide(ctx, slide) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide();
  s.background = { color: '000000' };

  const imgEl = slide.body.find(e => e.type === 'image');
  if (imgEl) {
    try {
      const data = await fetchImageBase64(imgEl.src, ctx.config.basePath);
      s.addImage({ data, x: 0, y: 0, w: sw, h: sh, sizing: { type: 'cover', w: sw, h: sh } });
    } catch (err) {
      logger.warn(`Could not load image "${imgEl.src}": ${err.message}`);
    }
  }

  if (slide.title) {
    s.addShape(pres.shapes.RECTANGLE, {
      x: 0, y: sh - 1.2, w: sw, h: 1.2,
      fill: { color: '000000', transparency: 40 },
      line: { color: '000000', transparency: 100 },
    });
    s.addText(slide.title, {
      x: 0.5, y: sh - 1.1, w: sw - 1, h: 1,
      fontSize: 28,
      fontFace: theme.fonts.title,
      color: theme.colors.white,
      bold: true,
      valign: 'middle',
    });
  }

  addChrome(ctx, s);
  if (slide.notes) s.addNotes(slide.notes);
}

// ── Image Left Layout ─────────────────────────────────────────────────────────
async function renderImageLeftSlide(ctx, slide) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide();
  s.background = { color: theme.colors.background };

  addSlideTitle(ctx, s, slide.title);

  const imgEl = slide.body.find(e => e.type === 'image');
  const otherEls = slide.body.filter(e => e.type !== 'image');

  const imgW = sw * 0.45;
  if (imgEl) {
    try {
      const data = await fetchImageBase64(imgEl.src, ctx.config.basePath);
      s.addImage({ data, x: 0.5, y: CONTENT_Y, w: imgW - 0.3, h: sh - CONTENT_Y - 0.4, sizing: { type: 'contain', w: imgW - 0.3, h: sh - CONTENT_Y - 0.4 } });
    } catch (err) {
      logger.warn(`Could not load image "${imgEl.src}": ${err.message}`);
    }
  }

  let curY = CONTENT_Y;
  let consumed = 0;
  for (const el of otherEls) {
    const available = sh - BOTTOM_MARGIN - curY;
    if (available < 0.2 && curY > CONTENT_Y) break;
    const elH = Math.min(estimateElementHeight(el, sw * 0.5, theme), available);
    await renderElement(ctx, s, el, imgW + 0.3, curY, sw - imgW - 0.8, elH);
    curY += elH + 0.12;
    consumed++;
  }

  addChrome(ctx, s);
  if (slide.notes) s.addNotes(slide.notes);

  // Anything that didn't fit next to the image continues on a full-width
  // "(cont.)" slide instead of silently disappearing.
  const leftover = otherEls.slice(consumed);
  if (leftover.length) {
    await renderFlowSlide(ctx, { title: slide.title, body: leftover, notes: null }, { partOffset: 1 });
  }
}

// ── Element Renderer ──────────────────────────────────────────────────────────
async function renderElement(ctx, s, el, x, y, w, h) {
  switch (el.type) {
    case 'paragraph':
      return renderParagraph(ctx, s, el, x, y, w, h);

    case 'list':
      return renderList(ctx, s, el, x, y, w, h);

    case 'tasklist':
      return renderTaskList(ctx, s, el, x, y, w, h);

    case 'heading': {
      const { theme } = ctx;
      s.addText(el.text, {
        x, y, w, h: Math.min(0.45, h),
        fontSize: el.level === 2 ? 18 : el.level === 3 ? 15 : 13,
        fontFace: theme.fonts.title,
        color: theme.colors.accent,
        bold: true,
      });
      return;
    }

    case 'code':
      return renderCodeBlock(ctx, s, el, x, y, w, h);

    case 'mermaid':
      return renderMermaidElement(ctx, s, el, x, y, w, h);

    case 'table':
      return renderTableElement(ctx, s, el, x, y, w, h);

    case 'image':
      return renderImageElement(ctx, s, el, x, y, w, h);

    case 'quote':
      return renderQuoteElement(ctx, s, el, x, y, w, h);

    case 'callout':
      return renderCalloutElement(ctx, s, el, x, y, w, h);

    case 'math':
      return renderMathElement(ctx, s, el, x, y, w, h);
  }
}

function renderParagraph(ctx, s, el, x, y, w, h) {
  const { theme } = ctx;
  const runs = htmlToRuns(el.html || el.text || '', { color: theme.colors.body }, theme.fonts.code);
  s.addText(runs, {
    x, y, w, h: Math.max(h, 0.3),
    fontSize: theme.sizes.contentSlide.body,
    fontFace: theme.fonts.body,
    wrap: true,
    valign: 'top',
  });
}

function renderList(ctx, s, el, x, y, w, h) {
  const { theme } = ctx;
  if (!el.items || el.items.length === 0) return;

  const runs = [];
  el.items.forEach((item, i) => {
    const itemRuns = htmlToRuns(
      item.html || item.text || '',
      { fontSize: theme.sizes.contentSlide.body, color: theme.colors.body },
      theme.fonts.code
    );
    itemRuns.forEach((run, ri) => {
      const options = { ...run.options };
      if (ri === 0) {
        options.bullet = item.ordered ? { type: 'number' } : true;
        options.indentLevel = item.indent || 0;
        options.paraSpaceAfter = 4;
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
    valign: 'top',
  });
}

function renderTaskList(ctx, s, el, x, y, w, h) {
  const { theme } = ctx;
  if (!el.items || el.items.length === 0) return;

  const runs = el.items.map((item, i) => ({
    text: `${item.checked ? '✓' : '○'}  ${item.text}`,
    options: {
      fontSize: theme.sizes.contentSlide.body,
      color: item.checked ? theme.colors.accent : theme.colors.body,
      strike: item.checked,
      breakLine: i < el.items.length - 1,
      paraSpaceAfter: 4,
    },
  }));

  s.addText(runs, { x, y, w, h: Math.max(h, 0.4), fontFace: theme.fonts.body, valign: 'top' });
}

async function renderCodeBlock(ctx, s, el, x, y, w, h) {
  const { pres, theme } = ctx;
  const boxH = Math.max(h, 0.5);

  // Background
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x, y, w, h: boxH,
    fill: { color: theme.colors.codeBackground },
    line: { color: theme.colors.codeBorder, width: 1 },
    rectRadius: 0.05,
  });

  // Editor-style "traffic light" dots for a modern, polished code-block look
  const dotColors = ['ED6A5E', 'F4BF4F', '61C454'];
  dotColors.forEach((color, i) => {
    s.addShape(pres.shapes.OVAL, {
      x: x + 0.15 + i * 0.2, y: y + 0.12, w: 0.1, h: 0.1,
      fill: { color }, line: { color },
    });
  });

  // Language label
  if (el.lang && el.lang !== 'text') {
    s.addText(el.lang.toUpperCase(), {
      x: x + w - 1, y: y + 0.08, w: 0.9, h: 0.22,
      fontSize: 9,
      fontFace: theme.fonts.code,
      color: theme.colors.muted,
      align: 'right',
    });
  }

  // Auto-shrink the font a little for long snippets so they fit the box
  // instead of overflowing/overlapping whatever comes after them.
  const chromeH = 0.32; // reserved header strip for the traffic-light dots
  const codeLines = (el.code || '').split('\n');
  const availableH = Math.max(boxH - chromeH - 0.1, 0.3);
  const baseSize = theme.sizes.code;
  const approxLineH = baseSize / 56; // inches per line, rough estimate for code fonts
  const maxLines = Math.max(1, Math.floor(availableH / approxLineH));
  const fontSize = codeLines.length > maxLines
    ? Math.max(9, Math.floor(baseSize * maxLines / codeLines.length))
    : baseSize;

  // Syntax-highlighted runs. A run array doesn't auto-wrap embedded "\n"
  // the way a plain string does, so each source line becomes its own run
  // with an explicit breakLine flag.
  const tokens = highlightCode(el.code || '', el.lang);
  const runs = [];
  tokens.forEach(tok => {
    const tokLines = tok.text.split('\n');
    tokLines.forEach((line, i) => {
      if (line.length > 0) {
        runs.push({ text: line, options: { color: tok.color ? tok.color : theme.colors.body, breakLine: false } });
      }
      if (i < tokLines.length - 1) {
        if (runs.length > 0) runs[runs.length - 1].options.breakLine = true;
        else runs.push({ text: '', options: { breakLine: true } });
      }
    });
  });
  if (runs.length === 0) runs.push({ text: el.code || '', options: { color: theme.colors.body } });

  s.addText(runs, {
    x: x + 0.15, y: y + chromeH, w: w - 0.3, h: availableH,
    fontSize,
    fontFace: theme.fonts.code,
    valign: 'top',
  });
}

async function renderMermaidElement(ctx, s, el, x, y, w, h) {
  const { pres, theme } = ctx;

  let imgData;
  try {
    imgData = await renderMermaid(el.code, ctx.mermaidOptions);
  } catch (err) {
    // Fallback: show error box
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x, y, w, h: Math.max(h, 0.5),
      fill: { color: theme.colors.calloutWarning },
      line: { color: theme.colors.calloutWarningBorder, width: 1 },
      rectRadius: 0.05,
    });
    s.addText(`Diagram: ${el.code.split('\n')[0]}`, {
      x: x + 0.2, y: y + 0.1, w: w - 0.4, h: Math.max(h - 0.2, 0.3),
      fontSize: 13, fontFace: theme.fonts.code, color: theme.colors.body,
    });
    return;
  }

  s.addImage({ data: imgData, x, y, w, h: Math.max(h, 0.5), sizing: { type: 'contain', w, h: Math.max(h, 0.5) } });
}

// Column widths proportional to each column's longest content, rather than
// splitting the table width equally — a "Model" column and a "Cost per 1M
// tokens" column shouldn't get the same width.
function computeColWidths(el, totalW) {
  const colCount = el.headers.length;
  const lens = new Array(colCount).fill(1);
  el.headers.forEach((hd, i) => { lens[i] = Math.max(lens[i], (hd.text || '').length); });
  el.rows.forEach(row => row.forEach((cell, i) => {
    if (i < colCount) lens[i] = Math.max(lens[i], (cell.text || '').length);
  }));
  const totalLen = lens.reduce((a, b) => a + b, 0);
  const minW = totalW * 0.09;
  const raw = lens.map(len => Math.max(minW, (len / totalLen) * totalW));
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map(cw => (cw / sum) * totalW);
}

// A table cell's parsed content carries both a flattened `text` string and
// rich `runs` (bold/italic/code/links) — use the runs when there's actual
// formatting to preserve, otherwise a plain string keeps things simple.
function tableCellText(cell, runOptions) {
  if (cell.runs && cell.runs.length > 1) {
    return cell.runs.map(r => ({ text: r.text, options: { ...runOptions, ...r.options } }));
  }
  return cell.text;
}

async function renderTableElement(ctx, s, el, x, y, w) {
  const { theme } = ctx;
  const colWidths = computeColWidths(el, w);
  // GFM column alignment (`:---`, `---:`, `:---:`) — falls back to the
  // conventional "centered header / left-aligned body" when a column
  // doesn't specify one.
  const aligns = el.aligns || [];

  const headerRow = el.headers.map((hd, i) => ({
    text: hd.text,
    options: {
      fill: { color: theme.colors.tableHeader },
      color: theme.colors.tableHeaderText,
      bold: true,
      fontSize: theme.sizes.table,
      fontFace: theme.fonts.body,
      align: aligns[i] || 'center',
      valign: 'middle',
    },
  }));

  const dataRows = el.rows.map((row, ri) => {
    const runOptions = { color: theme.colors.body, fontSize: theme.sizes.table, fontFace: theme.fonts.body };
    return row.map((cell, i) => ({
      text: tableCellText(cell, runOptions),
      options: {
        ...runOptions,
        fill: { color: ri % 2 === 0 ? theme.colors.background : theme.colors.tableAlt },
        align: aligns[i] || 'left',
        valign: 'middle',
      },
    }));
  });

  s.addTable([headerRow, ...dataRows], {
    x, y, w,
    colW: colWidths,
    border: { pt: 0.5, color: theme.colors.tableBorder },
    rowH: 0.32,
  });
}

async function renderImageElement(ctx, s, el, x, y, w, h) {
  try {
    const data = await fetchImageBase64(el.src, ctx.config.basePath);
    const avH = Math.min(h, 2.5);
    s.addImage({ data, x, y, w, h: avH, sizing: { type: 'contain', w, h: avH }, altText: el.alt || '' });
    if (el.alt) {
      s.addText(el.alt, {
        x, y: y + avH + 0.05, w, h: 0.25,
        fontSize: 10, fontFace: ctx.theme.fonts.body,
        color: ctx.theme.colors.muted, align: 'center', italic: true,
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

  const runs = htmlToRuns(el.html || el.text || '', { italic: true, color: theme.colors.body }, theme.fonts.code);
  s.addText(runs, {
    x: x + 0.18, y, w: w - 0.2, h: Math.max(h, 0.4),
    fontSize: theme.sizes.contentSlide.body,
    fontFace: theme.fonts.body,
    wrap: true,
    valign: 'middle',
  });
}

function renderCalloutElement(ctx, s, el, x, y, w, h) {
  const { pres, theme } = ctx;

  const typeMap = {
    info:    { bg: theme.colors.calloutInfo,    border: theme.colors.calloutInfoBorder,    icon: 'ℹ' },
    warning: { bg: theme.colors.calloutWarning, border: theme.colors.calloutWarningBorder, icon: '⚠' },
    success: { bg: theme.colors.calloutSuccess, border: theme.colors.calloutSuccessBorder, icon: '✓' },
    danger:  { bg: theme.colors.calloutDanger,  border: theme.colors.calloutDangerBorder,  icon: '✕' },
  };

  const style = typeMap[el.calloutType] || typeMap.info;
  const ch = Math.max(h, 0.55);

  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x, y, w, h: ch,
    fill: { color: style.bg },
    line: { color: style.border, width: 1.5 },
    rectRadius: 0.06,
  });

  const bodyRuns = htmlToRuns(
    el.html || el.text || '',
    { color: theme.colors.body, fontSize: theme.sizes.contentSlide.body },
    theme.fonts.code
  );

  s.addText([
    { text: `${style.icon}  `, options: { bold: true, color: style.border, fontSize: 14 } },
    ...bodyRuns,
  ], {
    x: x + 0.15, y: y + 0.07, w: w - 0.3, h: ch - 0.14,
    fontFace: theme.fonts.body,
    wrap: true,
    valign: 'top',
  });
}

async function renderMathElement(ctx, s, el, x, y, w, h) {
  const { theme } = ctx;
  const boxH = Math.max(h, el.display ? 0.9 : 0.4);

  try {
    const { dataUri } = await renderLatexToPng(el.expr || '', {
      display: !!el.display,
      color: `#${theme.colors.body}`,
    });
    // 'contain' fits the image's real dimensions inside the box without
    // distorting its aspect ratio, and centers it — the image is a real
    // PNG (see src/latex/index.js), so pptxgenjs can read its intrinsic
    // size correctly, unlike the raw SVG this used to receive.
    s.addImage({ data: dataUri, x, y, w, h: boxH, sizing: { type: 'contain', w, h: boxH } });
    return;
  } catch (err) {
    // renderLatexToPng has its own internal error-placeholder path and
    // shouldn't normally throw; this is a last-resort safety net so a
    // single bad formula can't crash the whole export.
  }

  // Fallback: raw LaTeX source as plain text
  s.addText(el.expr || '', {
    x, y, w, h: Math.max(h, 0.3),
    fontSize: theme.sizes.contentSlide.body,
    fontFace: theme.fonts.code,
    color: theme.colors.body,
  });
}

function stripHtml(html) { return html.replace(/<[^>]+>/g, '').trim(); }

// Converts the small inline-HTML vocabulary the parser produces
// (<b>, <i>, <s>, <code>, <a href="...">) into an array of pptxgenjs text
// runs, so bold/italic/strikethrough/links/inline-code actually render
// instead of being silently stripped down to plain text (or, for titles/
// subtitles that skipped this step entirely, left as literal markdown
// like "**text**").
function htmlToRuns(html, baseOptions = {}, codeFontFace = null) {
  const decode = str => str
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

  if (!html) return [{ text: '', options: { ...baseOptions } }];

  const tokens = html.match(/<\/?[a-z]+(?:\s+href="[^"]*")?>|[^<]+/gi) || [html];
  const runs = [];
  const stack = [];
  let href = null;

  for (const tok of tokens) {
    const openMatch = tok.match(/^<([a-z]+)(?:\s+href="([^"]*)")?>$/i);
    const closeMatch = tok.match(/^<\/([a-z]+)>$/i);

    if (openMatch) {
      stack.push(openMatch[1].toLowerCase());
      if (openMatch[2] !== undefined) href = openMatch[2];
      continue;
    }
    if (closeMatch) {
      const tag = closeMatch[1].toLowerCase();
      const idx = stack.lastIndexOf(tag);
      if (idx !== -1) stack.splice(idx, 1);
      if (tag === 'a') href = null;
      continue;
    }

    const text = decode(tok);
    if (!text) continue;

    const options = { ...baseOptions };
    if (stack.includes('b')) options.bold = true;
    if (stack.includes('i')) options.italic = true;
    if (stack.includes('s')) options.strike = true;
    if (stack.includes('code') && codeFontFace) options.fontFace = codeFontFace;
    if (href) options.hyperlink = { url: href };

    runs.push({ text, options });
  }

  return runs.length ? runs : [{ text: decode(stripHtml(html)), options: { ...baseOptions } }];
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function addSlideTitle(ctx, s, title) {
  if (!title) return;
  const { pres, theme, sw } = ctx;

  s.addText(title, {
    x: 0.5, y: 0.3, w: sw - 1, h: 0.65,
    fontSize: theme.sizes.contentSlide.title,
    fontFace: theme.fonts.title,
    color: theme.colors.title,
    bold: true,
    valign: 'middle',
    wrap: true,
    margin: 0,
  });

  // Short accent-colored underline for a more designed, less "default
  // template" feel.
  s.addShape(pres.shapes.RECTANGLE, {
    x: 0.5, y: 1.0, w: 0.55, h: 0.045,
    fill: { color: theme.colors.accent },
    line: { color: theme.colors.accent },
  });
}

// Slide number, footer text, and logo — the three pieces of persistent
// per-slide "chrome". Slide numbers use pptxgenjs's native auto-updating
// `slideNumber` field (a real PowerPoint field code) rather than a static
// text box, so numbers stay correct if slides are reordered/added later in
// PowerPoint itself.
function addChrome(ctx, s) {
  addSlideNumber(ctx, s);
  addFooter(ctx, s);
  addLogo(ctx, s);
}

function addSlideNumber(ctx, s) {
  if (ctx.config.slideNumbers === false) return;
  const { theme, sw, sh } = ctx;

  s.slideNumber = {
    x: sw - 0.9, y: sh - 0.38, w: 0.6, h: 0.3,
    fontFace: theme.fonts.body,
    fontSize: 10,
    color: theme.colors.muted,
    align: 'right',
  };
}

function addFooter(ctx, s) {
  const footer = ctx.config.footer;
  if (!footer) return;
  const { theme, sw, sh } = ctx;

  s.addText(footer, {
    x: 0.5, y: sh - 0.36, w: sw - 2.2, h: 0.28,
    fontSize: 9,
    fontFace: theme.fonts.body,
    color: theme.colors.muted,
    align: 'left',
    valign: 'middle',
  });
}

function addLogo(ctx, s) {
  if (!ctx.logoDataUri) return;
  const { sw, sh } = ctx;
  const size = 0.32;

  s.addImage({
    data: ctx.logoDataUri,
    x: sw - size - 0.35, y: sh - size - 0.22, w: size, h: size,
    sizing: { type: 'contain', w: size, h: size },
  });
}

// Builds Mermaid `themeVariables` (fed via the fully-customizable "base"
// theme, see src/diagrams/index.js) from the active presentation theme, so
// every diagram picks up the deck's own font, accent color, and background
// instead of always rendering as a plain white-background default-theme box
// dropped onto a themed slide.
function buildMermaidOptions(theme) {
  const c = theme.colors;
  return {
    background: `#${c.background}`,
    themeVariables: {
      fontFamily: theme.fonts.body,
      background: `#${c.background}`,
      primaryColor: `#${c.accentLight}`,
      primaryTextColor: `#${c.body}`,
      primaryBorderColor: `#${c.accent}`,
      secondaryColor: `#${c.accentLight}`,
      tertiaryColor: `#${c.background}`,
      lineColor: `#${c.accent}`,
      textColor: `#${c.body}`,
      titleColor: `#${c.title}`,
      mainBkg: `#${c.accentLight}`,
      nodeTextColor: `#${c.body}`,
      nodeBorder: `#${c.accent}`,
      clusterBkg: `#${c.accentLight}`,
      clusterBorder: `#${c.accent}`,
      edgeLabelBackground: `#${c.background}`,
      actorBkg: `#${c.accentLight}`,
      actorBorder: `#${c.accent}`,
      actorTextColor: `#${c.body}`,
      actorLineColor: `#${c.accent}`,
      signalColor: `#${c.body}`,
      signalTextColor: `#${c.body}`,
      labelBoxBkgColor: `#${c.accentLight}`,
      labelBoxBorderColor: `#${c.accent}`,
      labelTextColor: `#${c.body}`,
      noteBkgColor: `#${c.calloutInfo}`,
      noteBorderColor: `#${c.calloutInfoBorder}`,
      noteTextColor: `#${c.body}`,
      pie1: `#${c.accent}`,
      pie2: `#${c.accentLight}`,
      pieOuterStrokeColor: `#${c.accent}`,
      pieTitleTextColor: `#${c.title}`,
      pieSectionTextColor: `#${c.body}`,
      pieOpacity: '1',
    },
  };
}

function estimateElementHeight(el, w, theme) {
  switch (el.type) {
    case 'paragraph': {
      const chars = (el.text || '').length;
      const charsPerLine = Math.max(20, Math.floor(w * 8.5));
      const lines = Math.max(1, Math.ceil(chars / charsPerLine));
      return lines * 0.28 + 0.08;
    }
    case 'list': {
      const items = el.items || [];
      const charsPerLine = Math.max(20, Math.floor(w * 8.5));
      let lines = 0;
      items.forEach(it => {
        lines += Math.max(1, Math.ceil((it.text || '').length / charsPerLine));
      });
      return lines * 0.3 + items.length * 0.04 + 0.1;
    }
    case 'tasklist': return (el.items || []).length * 0.3 + 0.1;
    case 'code': {
      const lines = (el.code || '').split('\n').length;
      return lines * 0.2 + 0.45;
    }
    case 'mermaid': return 2.5;
    case 'table': return (((el.rows || []).length) + 1) * 0.32 + 0.1;
    case 'image': return 2.2;
    case 'quote': {
      const chars = (el.text || '').length;
      const charsPerLine = Math.max(20, Math.floor(w * 7));
      const lines = Math.max(1, Math.ceil(chars / charsPerLine));
      return Math.max(0.55, lines * 0.32 + 0.2);
    }
    case 'callout': {
      const chars = (el.text || '').length;
      const charsPerLine = Math.max(20, Math.floor(w * 8));
      const lines = Math.max(1, Math.ceil(chars / charsPerLine));
      return Math.max(0.55, lines * 0.3 + 0.25);
    }
    case 'math': {
      if (!el.display) return 0.35;
      const expr = el.expr || '';
      const rows = (expr.match(/\\\\/g) || []).length + 1;
      const isComplex = /\\frac|\\sum|\\int|\\prod|\\begin/.test(expr);
      return Math.min(2.2, 0.55 + rows * 0.35 + (isComplex ? 0.25 : 0));
    }
    case 'heading': return 0.45;
    default: return 0.4;
  }
}
