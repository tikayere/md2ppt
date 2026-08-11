// Presentation AST — the shape every stage of the pipeline (parser →
// semantic classifier → layout engine → renderer) agrees on. Kept as plain
// objects (documented via JSDoc typedefs, not classes/TS) so parser output
// can be asserted against directly in tests.
//
//   Presentation { metadata, slides: Slide[] }
//   Slide        { id, index, type, semanticType, semanticData, title,
//                  subtitle, blocks: Block[], notes }
//   Block        a discriminated union on `.type` — see the parser for the
//                full list (heading/paragraph/list/tasklist/table/image/
//                code/quote/callout/math/mermaid/columns/grid/chart/quiz/
//                gallery/walkthrough/timeline/video).
//
// `semanticType`/`semanticData` (set by src/semantic) let the layout engine
// pick a specialized template (agenda/timeline/quiz/gallery/walkthrough/
// columns/grid) instead of the generic top-to-bottom "flow" layout.

/**
 * @typedef {object} Presentation
 * @property {object} metadata
 * @property {Slide[]} slides
 */

/**
 * @typedef {object} Slide
 * @property {number} id
 * @property {number} index
 * @property {'title'|'section'|'content'} type
 * @property {string|null} semanticType
 * @property {object|null} semanticData
 * @property {string|null} title
 * @property {string|null} subtitle
 * @property {object[]} blocks
 * @property {string|null} notes
 */

let nextSlideId = 0;

/** Builds a Slide AST node with sane defaults; used by the parser. */
export function createSlide(overrides = {}) {
  return {
    id: nextSlideId++,
    index: 0,
    type: "content",
    semanticType: null,
    semanticData: null,
    title: null,
    subtitle: null,
    blocks: [],
    notes: null,
    ...overrides,
  };
}

/** Resets the slide id counter — call between independent parse runs (tests). */
export function resetSlideIds() {
  nextSlideId = 0;
}

export function createPresentation(slides, metadata = {}) {
  return { metadata, slides };
}
