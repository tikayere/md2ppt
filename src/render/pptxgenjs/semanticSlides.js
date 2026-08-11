// Semantic templates: agenda, timeline, quiz, gallery, code walkthrough,
// columns, grid. Each consumes the geometry src/layout already computed for
// its `slide.semanticType`/`slide.semanticData` and just draws.

import { CONTENT_MASTER } from "./masters.js";
import { addSlideTitle } from "./contentSlides.js";
import { renderBlock, renderCodeBlock } from "./blocks.js";
import { estimateElementHeight, CONTENT_Y, BOTTOM_MARGIN } from "../../layout/index.js";
import { fetchImageBase64 } from "../../utils/images.js";
import { logger } from "../../utils/logger.js";

export function renderAgendaTemplate(ctx, slide, plan) {
  const { pres, theme, sw } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });

  s.addText(slide.title || "Agenda", {
    x: 0.5, y: 0.35, w: sw - 1, h: 0.7,
    fontSize: theme.sizes.contentSlide.title,
    fontFace: theme.fonts.title,
    color: theme.colors.title,
    bold: true,
  });

  const { placements } = plan.pages[0];
  placements.forEach(({ item, x, y, w, h, index }) => {
    if (index % 2 === 0) {
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
        x, y, w, h,
        fill: { color: theme.colors.accentLight },
        line: { color: theme.colors.accentLight },
        rectRadius: 0.04,
      });
    }

    // Internal slide link: jump straight to the matching section slide, if
    // one exists with this exact title — computed once up-front in
    // src/render/pptxgenjs/index.js (every slide's final physical page
    // number is known before rendering starts).
    const target = ctx.slideIndexByTitle?.get((item.text || "").trim());
    const linkOpt = target != null ? { hyperlink: { slide: target } } : {};

    s.addText(
      [
        { text: `${String(index + 1).padStart(2, "0")}`, options: { color: theme.colors.accent, bold: true, fontSize: 14, ...linkOpt } },
        { text: `  ${item.text}`, options: { color: theme.colors.body, fontSize: 15, ...linkOpt } },
      ],
      { x: x + 0.2, y, w: w - 0.2, h, fontFace: theme.fonts.body, valign: "middle" },
    );
  });

  if (slide.notes) s.addNotes(slide.notes);
}

export function renderTimelineTemplate(ctx, slide, plan) {
  const { pres, theme, sw, sh } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  addSlideTitle(ctx, s, slide.title || "Timeline");

  const { orientation, placements } = plan.pages[0];

  if (orientation === "horizontal") {
    const lineY = CONTENT_Y + 0.5;
    s.addShape(pres.shapes.LINE, { x: 0.5, y: lineY, w: sw - 1, h: 0, line: { color: theme.colors.accent, width: 2 } });

    placements.forEach(({ item, x, y, w }) => {
      const cx = x + w / 2;
      s.addShape(pres.shapes.OVAL, {
        x: cx - 0.09, y: lineY - 0.09, w: 0.18, h: 0.18,
        fill: { color: theme.colors.accent },
        line: { color: theme.colors.background, width: 2 },
      });
      s.addText(item.marker, {
        x, y: lineY - 0.55, w, h: 0.4,
        align: "center", bold: true, color: theme.colors.accent, fontFace: theme.fonts.title, fontSize: 16,
      });
      s.addText(item.text, {
        x, y: lineY + 0.25, w, h: sh - lineY - 0.25 - BOTTOM_MARGIN,
        align: "center", color: theme.colors.body, fontFace: theme.fonts.body, fontSize: 12, valign: "top", wrap: true,
      });
    });
  } else {
    placements.forEach(({ item, x, y, w, h }) => {
      s.addShape(pres.shapes.OVAL, {
        x, y: y + h / 2 - 0.07, w: 0.14, h: 0.14,
        fill: { color: theme.colors.accent }, line: { color: theme.colors.accent },
      });
      s.addText(
        [
          { text: `${item.marker}  `, options: { bold: true, color: theme.colors.accent } },
          { text: item.text, options: { color: theme.colors.body } },
        ],
        { x: x + 0.3, y, w: w - 0.3, h, valign: "middle", fontFace: theme.fonts.body, fontSize: 14 },
      );
    });
  }

  if (slide.notes) s.addNotes(slide.notes);
}

const QUIZ_LETTERS = "ABCDEFGH";

export function renderQuizTemplate(ctx, slide, plan) {
  const { pres, theme, sw } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  const { questionY, questionH, placements } = plan.pages[0];
  const data = slide.semanticData;

  s.addText(data.question, {
    x: 0.7, y: questionY, w: sw - 1.4, h: questionH,
    fontSize: 26, fontFace: theme.fonts.title, color: theme.colors.title, bold: true, align: "center", valign: "middle", wrap: true,
  });

  const revealAnswer = ctx.config.quizAnswers === true;
  placements.forEach(({ option, x, y, w, h }, i) => {
    const highlight = revealAnswer && option.correct;
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x, y, w, h,
      fill: { color: highlight ? theme.colors.calloutSuccess : theme.colors.accentLight },
      line: { color: highlight ? theme.colors.calloutSuccessBorder : theme.colors.accent, width: 1.5 },
      rectRadius: 0.06,
    });
    s.addText(
      [
        { text: `${QUIZ_LETTERS[i] || i + 1}.  `, options: { bold: true, color: theme.colors.accent } },
        { text: option.text, options: { color: theme.colors.body } },
      ],
      { x: x + 0.2, y, w: w - 0.3, h, valign: "middle", fontFace: theme.fonts.body, fontSize: 16 },
    );
  });

  // The correct answer always goes into speaker notes (presenter-only)
  // regardless of `--quiz-answers`, so a presenter never has to remember it.
  const correct = data.options.find((o) => o.correct);
  const notesParts = [];
  if (correct) notesParts.push(`Correct answer: ${correct.text}`);
  if (slide.notes) notesParts.push(slide.notes);
  if (notesParts.length) s.addNotes(notesParts.join("\n\n"));
}

export async function renderGalleryTemplate(ctx, slide, plan) {
  const { pres } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  addSlideTitle(ctx, s, slide.title);

  for (const p of plan.pages[0].placements) {
    try {
      const data = await fetchImageBase64(p.image.src, ctx.config.basePath);
      s.addImage({ data, x: p.x, y: p.y, w: p.w, h: p.h, sizing: { type: "cover", w: p.w, h: p.h }, altText: p.image.alt || "" });
    } catch (err) {
      logger.warn(`Could not load image "${p.image.src}": ${err.message}`);
    }
    if (p.image.alt) {
      s.addText(p.image.alt, {
        x: p.x, y: p.y + p.h - 0.32, w: p.w, h: 0.32,
        fontSize: 10, color: "FFFFFF", fill: { color: "000000", transparency: 35 }, align: "center", valign: "middle",
      });
    }
  }

  if (slide.notes) s.addNotes(slide.notes);
}

export async function renderColumnsTemplate(ctx, slide, plan) {
  const { pres } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  addSlideTitle(ctx, s, slide.title);

  for (const p of plan.pages[0].placements) {
    await renderBlock(ctx, s, p.block, p.x, p.y, p.w, p.h);
  }

  if (slide.notes) s.addNotes(slide.notes);
}

export async function renderGridTemplate(ctx, slide, plan) {
  const { pres, theme } = ctx;
  const s = pres.addSlide({ masterName: CONTENT_MASTER });
  addSlideTitle(ctx, s, slide.title);

  for (const cell of plan.pages[0].cells) {
    let y = cell.y;
    for (const block of cell.blocks) {
      const available = cell.y + cell.h - y;
      if (available <= 0.15) break;
      const h = Math.min(estimateElementHeight(block, cell.w, theme), available);
      await renderBlock(ctx, s, block, cell.x, y, cell.w, h);
      y += h + 0.08;
    }
  }

  if (slide.notes) s.addNotes(slide.notes);
}

export async function renderWalkthroughTemplate(ctx, slide, plan) {
  const { pres, theme } = ctx;

  for (let i = 0; i < plan.pages.length; i++) {
    const page = plan.pages[i];
    const s = pres.addSlide({ masterName: CONTENT_MASTER });
    const stepTitle = `${slide.title ? `${slide.title} — ` : ""}Step ${i + 1}/${page.totalSteps}`;
    addSlideTitle(ctx, s, stepTitle);

    const rect = page.placements[0];
    const codeH = page.step.caption ? rect.h - 0.6 : rect.h;
    await renderCodeBlock(
      ctx, s, { type: "code", lang: page.lang, code: page.code },
      rect.x, rect.y, rect.w, codeH,
      { highlight: { from: page.step.from, to: page.step.to } },
    );

    if (page.step.caption) {
      s.addText(page.step.caption, {
        x: rect.x, y: rect.y + codeH + 0.15, w: rect.w, h: 0.45,
        fontSize: 14, fontFace: theme.fonts.body, color: theme.colors.body, italic: true, align: "center", valign: "middle",
      });
    }

    if (i === 0 && slide.notes) s.addNotes(slide.notes);
  }
}
