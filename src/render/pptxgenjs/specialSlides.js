// Title, section-divider, and quote templates — full-bleed decorative
// layouts rather than the generic top-to-bottom flow.

import { TITLE_MASTER, CONTENT_MASTER } from "./masters.js";
import { htmlToRuns } from "./runs.js";
import { renderFlowPage } from "./contentSlides.js";

export async function renderTitleSlide(ctx, slide, plan) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide({ masterName: TITLE_MASTER });

  s.addText(slide.title || "Untitled", {
    x: 0.8, y: sh * 0.28, w: sw - 1.6, h: 1.5,
    fontSize: theme.sizes.titleSlide.title,
    fontFace: theme.fonts.title,
    color: theme.colors.white,
    bold: true,
    align: "center",
    valign: "middle",
    wrap: true,
  });

  if (slide.subtitle) {
    const runs = htmlToRuns(slide.subtitle, { color: theme.colors.white }, theme.fonts.code);
    s.addText(runs, {
      x: 0.8, y: sh * 0.56, w: sw - 1.6, h: 0.8,
      fontSize: theme.sizes.titleSlide.subtitle,
      fontFace: theme.fonts.body,
      align: "center",
      valign: "middle",
      transparency: 20,
    });
  }

  const meta = [ctx.config.author, ctx.config.date].filter(Boolean).join(" · ");
  if (meta) {
    s.addText(meta, {
      x: 0.8, y: sh - 0.7, w: sw - 1.6, h: 0.4,
      fontSize: 11,
      fontFace: theme.fonts.body,
      color: theme.colors.white,
      align: "center",
      transparency: 40,
    });
  }

  if (slide.notes) s.addNotes(slide.notes);

  // The title slide is always slide.index === 0 with a leading "# Heading"
  // — but if that same first slide also has body content below its title/
  // subtitle, it has nowhere to go on the title layout itself, so it spills
  // onto its own flow slide(s) right after (see planSlide's `bodyPages`).
  const bodyPages = plan.bodyPages || [];
  for (let i = 0; i < bodyPages.length; i++) {
    await renderFlowPage(ctx, bodyPages[i], { title: slide.title, notes: null, partIndex: i });
  }
}

export function renderSectionSlide(ctx, slide) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  s.background = { color: theme.colors.titleSlideBackground };

  s.addShape(pres.shapes.OVAL, {
    x: sw * 0.6, y: -sh * 0.3, w: sh * 1.2, h: sh * 1.2,
    fill: { color: "FFFFFF", transparency: 93 },
    line: { color: "FFFFFF", transparency: 93 },
  });

  s.addText(slide.title || "", {
    x: 0.7, y: sh * 0.28, w: sw * 0.82, h: 1.4,
    fontSize: theme.sizes.sectionSlide.title,
    fontFace: theme.fonts.title,
    color: theme.colors.white,
    bold: true,
    valign: "middle",
    wrap: true,
  });

  if (slide.subtitle) {
    const runs = htmlToRuns(slide.subtitle, { color: theme.colors.white }, theme.fonts.code);
    s.addText(runs, {
      x: 0.7, y: sh * 0.62, w: sw * 0.72, h: 0.6,
      fontSize: theme.sizes.sectionSlide.subtitle,
      fontFace: theme.fonts.body,
      valign: "middle",
      transparency: 25,
    });
  }

  if (slide.notes) s.addNotes(slide.notes);
  return s;
}

export function renderQuoteSlide(ctx, slide, plan) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  s.background = { color: theme.colors.accentLight };

  s.addText("“", {
    x: 0.3, y: 0.1, w: 1.5, h: 1.5,
    fontSize: 120,
    fontFace: theme.fonts.title,
    color: theme.colors.accent,
    transparency: 30,
  });

  const quote = plan.pages[0]?.quote;
  if (quote) {
    s.addText(quote.text, {
      x: 0.7, y: sh * 0.2, w: sw - 1.4, h: sh * 0.55,
      fontSize: 22,
      fontFace: theme.fonts.body,
      color: theme.colors.body,
      italic: true,
      align: "center",
      valign: "middle",
      wrap: true,
    });
  }

  if (slide.title) {
    s.addText(`— ${slide.title}`, {
      x: 0.7, y: sh * 0.78, w: sw - 1.4, h: 0.5,
      fontSize: 14,
      fontFace: theme.fonts.body,
      color: theme.colors.muted,
      align: "center",
    });
  }

  if (slide.notes) s.addNotes(slide.notes);
  return s;
}
