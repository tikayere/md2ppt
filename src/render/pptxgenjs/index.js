// Top-level PptxGenJS renderer: consumes the Presentation AST + per-slide
// LayoutPlans (src/layout) and draws the deck. Slide masters (src/render/
// pptxgenjs/masters.js) carry the deck-wide chrome (background/logo/
// footer/slide-number) so individual slide templates only draw their own
// content.

import path from "path";
import PptxGenJS from "pptxgenjs";
import { planSlide } from "../../layout/index.js";
import { createSlide } from "../../ast/index.js";
import { fetchImageBase64 } from "../../utils/images.js";
import { logger } from "../../utils/logger.js";
import { defineMasters } from "./masters.js";
import { renderTitleSlide, renderSectionSlide, renderQuoteSlide } from "./specialSlides.js";
import { renderFlowTemplate, renderImageLeftTemplate, renderImageFullTemplate } from "./contentSlides.js";
import {
  renderAgendaTemplate,
  renderTimelineTemplate,
  renderQuizTemplate,
  renderGalleryTemplate,
  renderColumnsTemplate,
  renderGridTemplate,
  renderWalkthroughTemplate,
} from "./semanticSlides.js";

const W = 10; // Slide width inches (16:9)
const H = 5.625;
const W_WIDE = 13.33;
const H_WIDE = 7.5;

function pageCount(plan) {
  return Math.max(1, (plan.pages?.length || 0) + (plan.bodyPages?.length || 0));
}

export async function renderPresentation(slides, theme, config = {}) {
  const pres = new PptxGenJS();

  const layout = config.layout === "standard" ? "LAYOUT_4x3" : config.layout === "wide" ? "LAYOUT_WIDE" : "LAYOUT_16x9";
  pres.layout = layout;
  pres.title = config.title || "Presentation";
  pres.author = config.author || "slidecraft";

  const sw = layout === "LAYOUT_WIDE" ? W_WIDE : W;
  const sh = layout === "LAYOUT_4x3" ? 7.5 : H;
  const geom = { sw, sh };
  const ctx = { pres, theme, config, sw, sh };

  if (config.logo) {
    try {
      const logoRef = /^https?:\/\//.test(config.logo) ? config.logo : path.resolve(process.cwd(), config.logo);
      ctx.logoDataUri = await fetchImageBase64(logoRef, "");
    } catch (err) {
      logger.warn(`Could not load logo "${config.logo}": ${err.message}`);
    }
  }

  // `--toc` auto-generates an agenda slide from every other slide's title,
  // reusing the exact same "agenda" template a hand-written `# Agenda`
  // slide gets (see src/semantic/index.js) — it's the same UI concept.
  let orderedSlides = slides;
  if (config.toc) {
    const headings = slides.filter((s) => s.title && s.type !== "title").map((s) => s.title);
    if (headings.length > 0) {
      const tocSlide = createSlide({
        type: "content",
        title: "Agenda",
        semanticType: "agenda",
        semanticData: { items: headings.map((text) => ({ text })) },
      });
      orderedSlides = [tocSlide, ...slides];
    }
  }

  defineMasters(pres, theme, ctx);

  // Plan every slide up front (planSlide is a pure function of slide/theme/
  // geometry) so internal slide links (agenda → section) can resolve a
  // target's final physical slide number before any slide is actually
  // drawn — a logical slide may expand into several physical ones
  // (pagination overflow, one page per walkthrough step), so "slide N in
  // the source" and "PPTX slide number N" aren't the same thing.
  const plans = orderedSlides.map((slide) => planSlide(slide, theme, geom));

  const slideIndexByTitle = new Map();
  let physicalCount = 0;
  for (let i = 0; i < orderedSlides.length; i++) {
    const startNumber = physicalCount + 1;
    const title = (orderedSlides[i].title || "").trim();
    if (title && !slideIndexByTitle.has(title)) slideIndexByTitle.set(title, startNumber);
    physicalCount += pageCount(plans[i]);
  }
  ctx.slideIndexByTitle = slideIndexByTitle;

  for (let i = 0; i < orderedSlides.length; i++) {
    await renderSlide(ctx, orderedSlides[i], plans[i]);
  }

  return pres;
}

async function renderSlide(ctx, slide, plan) {
  switch (plan.template) {
    case "title":
      return renderTitleSlide(ctx, slide, plan);
    case "section":
      return renderSectionSlide(ctx, slide);
    case "quote":
      return renderQuoteSlide(ctx, slide, plan);
    case "image-full":
      return renderImageFullTemplate(ctx, slide, plan);
    case "image-left":
      return renderImageLeftTemplate(ctx, slide, plan);
    case "agenda":
      return renderAgendaTemplate(ctx, slide, plan);
    case "timeline":
      return renderTimelineTemplate(ctx, slide, plan);
    case "quiz":
      return renderQuizTemplate(ctx, slide, plan);
    case "gallery":
      return renderGalleryTemplate(ctx, slide, plan);
    case "columns":
      return renderColumnsTemplate(ctx, slide, plan);
    case "grid":
      return renderGridTemplate(ctx, slide, plan);
    case "walkthrough":
      return renderWalkthroughTemplate(ctx, slide, plan);
    default:
      return renderFlowTemplate(ctx, slide, plan);
  }
}
