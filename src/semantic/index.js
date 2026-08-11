// Semantic slide classification: looks at a parsed Slide (title + blocks)
// and decides whether it matches a known pattern the layout engine should
// give a specialized template instead of the generic top-to-bottom "flow"
// layout.
//
// Most of these are already unambiguous from an explicit directive block
// (":::quiz", ":::gallery", ":::walkthrough", ":::timeline", ":::columns",
// ":::grid" — see src/directives/index.js) — a slide whose entire body is
// one such block is classified straight from its type. The two genuinely
// heuristic cases (no directive required) are "Agenda"/"Outline"-titled
// slides and bare "Timeline"-titled slides with "year — text" list items,
// matching the spirit of the old detectLayout() heuristics in
// src/ppt/renderer.js.

const DIRECTIVE_SEMANTIC_TYPES = new Set([
  "quiz",
  "gallery",
  "walkthrough",
  "timeline",
  "columns",
  "grid",
]);

const AGENDA_TITLES = /^(agenda|outline|contents|table of contents)$/i;
const TIMELINE_TITLE = /^timeline$/i;
const TIMELINE_ITEM_RE = /^(\S+)\s+(.+)$/;

/**
 * @param {import('../ast/index.js').Slide} slide
 * @returns {{semanticType: string, semanticData: object}|null}
 */
export function classifySlide(slide) {
  if (slide.blocks.length === 1) {
    const block = slide.blocks[0];
    if (DIRECTIVE_SEMANTIC_TYPES.has(block.type)) {
      return { semanticType: block.type, semanticData: block };
    }
  }

  const title = (slide.title || "").trim();

  if (AGENDA_TITLES.test(title)) {
    const list = slide.blocks.length === 1 && slide.blocks[0].type === "list" ? slide.blocks[0] : null;
    if (list) {
      return { semanticType: "agenda", semanticData: { items: list.items } };
    }
  }

  if (TIMELINE_TITLE.test(title)) {
    const list = slide.blocks.find((b) => b.type === "list");
    if (list && list.items.length && list.items.every((it) => TIMELINE_ITEM_RE.test(it.text))) {
      const items = list.items.map((it) => {
        const m = it.text.match(TIMELINE_ITEM_RE);
        return { marker: m[1], text: m[2] };
      });
      return { semanticType: "timeline", semanticData: { items } };
    }
  }

  return null;
}
