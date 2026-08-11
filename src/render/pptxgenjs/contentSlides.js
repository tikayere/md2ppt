// Generic content templates: top-to-bottom "flow" (paginated), image-beside-
// content, and full-bleed image. Geometry comes entirely from the layout
// engine's plan (src/layout) — this module only draws.

import { CONTENT_MASTER } from "./masters.js";
import { renderBlock } from "./blocks.js";
import { fetchImageBase64 } from "../../utils/images.js";
import { logger } from "../../utils/logger.js";

function continuedTitle(title, part) {
  if (!title) return title;
  return part > 0 ? `${title} (cont.)` : title;
}

export function addSlideTitle(ctx, s, title) {
  if (!title) return;
  const { pres, theme, sw } = ctx;

  s.addText(title, {
    x: 0.5, y: 0.3, w: sw - 1, h: 0.65,
    fontSize: theme.sizes.contentSlide.title,
    fontFace: theme.fonts.title,
    color: theme.colors.title,
    bold: true,
    valign: "middle",
    wrap: true,
    margin: 0,
  });

  s.addShape(pres.shapes.RECTANGLE, {
    x: 0.5, y: 1.0, w: 0.55, h: 0.045,
    fill: { color: theme.colors.accent },
    line: { color: theme.colors.accent },
  });
}

export async function renderFlowPage(ctx, page, { title, notes, partIndex = 0 } = {}) {
  const { pres } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  addSlideTitle(ctx, s, continuedTitle(title, partIndex));

  for (const p of page.placements) {
    await renderBlock(ctx, s, p.block, p.x, p.y, p.w, p.h);
  }

  if (partIndex === 0 && notes) s.addNotes(notes);
  return s;
}

export async function renderFlowTemplate(ctx, slide, plan) {
  for (let i = 0; i < plan.pages.length; i++) {
    await renderFlowPage(ctx, plan.pages[i], { title: slide.title, notes: slide.notes, partIndex: i });
  }
}

async function renderImageLeftPicture(ctx, s, imgEl, x, y, w, h) {
  try {
    const data = await fetchImageBase64(imgEl.src, ctx.config.basePath);
    s.addImage({ data, x, y, w, h, sizing: { type: "contain", w, h } });
  } catch (err) {
    logger.warn(`Could not load image "${imgEl.src}": ${err.message}`);
  }
}

export async function renderImageLeftTemplate(ctx, slide, plan) {
  const { pres } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  addSlideTitle(ctx, s, slide.title);

  const main = plan.pages[0];
  for (const p of main.placements) {
    if (p.isImage) {
      await renderImageLeftPicture(ctx, s, p.block, p.x, p.y, p.w, p.h);
    } else {
      await renderBlock(ctx, s, p.block, p.x, p.y, p.w, p.h);
    }
  }
  if (slide.notes) s.addNotes(slide.notes);

  // Anything that didn't fit next to the image continues on full-width
  // "(cont.)" slides — planImageLeft() already marks these `isContinuation`.
  const leftoverPages = plan.pages.slice(1);
  for (let i = 0; i < leftoverPages.length; i++) {
    await renderFlowPage(ctx, leftoverPages[i], { title: slide.title, notes: null, partIndex: i + 1 });
  }
}

export async function renderImageFullTemplate(ctx, slide, plan) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  s.background = { color: "000000" };

  const imgEl = slide.blocks.find((b) => b.type === "image");
  const rect = plan.pages[0].placements[0];
  if (imgEl) {
    try {
      const data = await fetchImageBase64(imgEl.src, ctx.config.basePath);
      s.addImage({ data, x: rect.x, y: rect.y, w: rect.w, h: rect.h, sizing: { type: "cover", w: rect.w, h: rect.h } });
    } catch (err) {
      logger.warn(`Could not load image "${imgEl.src}": ${err.message}`);
    }
  }

  if (slide.title) {
    s.addShape(pres.shapes.RECTANGLE, {
      x: 0, y: sh - 1.2, w: sw, h: 1.2,
      fill: { color: "000000", transparency: 40 },
      line: { color: "000000", transparency: 100 },
    });
    s.addText(slide.title, {
      x: 0.5, y: sh - 1.1, w: sw - 1, h: 1,
      fontSize: 28, fontFace: theme.fonts.title, color: theme.colors.white, bold: true, valign: "middle",
    });
  }

  if (slide.notes) s.addNotes(slide.notes);
}
