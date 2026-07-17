# Fix: Mermaid diagrams and LaTeX math not rendering

## Summary

Both bugs had the same underlying mechanism: **pptxgenjs cannot embed SVG
images when running under Node.js.** Its SVG code path only works in a
browser (it needs an HTML5 `<canvas>` to rasterize SVG → PNG internally,
which doesn't exist in Node). Confirmed directly in
`pptxgenjs/dist/pptxgen.cjs.js`:

```js
if (isNode && fs) {
  // console.log('Sorry, SVG is not supported in Node ...')
  rel.data = IMG_BROKEN;
  ...
}
```

Any SVG handed to `slide.addImage()` in this CLI tool was silently replaced
with pptxgenjs's built-in broken-image icon — regardless of whether the SVG
itself was well-formed. This explains why the shipped sample `.pptx` files
had `image-N-1.png` files that were actually **raw SVG data mislabeled with
a `.png` extension** (verify with `file samples/demo-modern.pptx`'s
extracted media — pre-fix, `file` reports "SVG Scalable Vector Graphics
image" for every "PNG").

## Bug 1 — Mermaid diagrams render as a placeholder

Two separate problems compounded:

1. **`mmdc` (mermaid-cli) failing silently.** `renderWithCli()` only checked
   `existsSync(outFile)` and swallowed all failure detail. The most common
   real-world cause: `mmdc` drives headless Chrome via Puppeteer, and
   Chrome's sandbox refuses to start when running as root (the default user
   in most Docker/CI containers) unless launched with `--no-sandbox`. There
   was no way to tell *why* it fell back to the placeholder.

2. **The placeholder itself was SVG**, so even when the diagram-unavailable
   message was correctly generated, pptxgenjs discarded it too (see
   Summary) — the user would see PowerPoint's own broken-image icon, not
   even the intended descriptive placeholder.

### Fix (`src/diagrams/index.js`)

- Always launch `mmdc` with a generated Puppeteer config containing
  `--no-sandbox --disable-setuid-sandbox`. Harmless on normal developer
  machines; fixes the most common CI/Docker failure mode.
- Capture and log the actual `mmdc` stderr/exit code via `logger.warn(...)`
  instead of swallowing it, so failures are visible and debuggable.
- Rasterize the fallback placeholder to a real PNG with `sharp` before
  returning it (same pattern already used correctly in
  `src/utils/images.js` for user-supplied images — just not applied here).

## Bug 2 — LaTeX does not render at all

Two independent, both-fatal problems:

1. **`foreignObject` + KaTeX HTML requires a real browser.** The old
   `src/latex/index.js` wrapped KaTeX's HTML/CSS output in
   `<svg><foreignObject>...</foreignObject></svg>` and handed that to
   `sharp` (and to PowerPoint's own SVG renderer, for anyone who did get an
   SVG through). Static SVG rasterizers (librsvg, which underlies both
   `sharp` and PowerPoint's native SVG support) do not implement
   `foreignObject` HTML layout at all — it silently renders as empty space.
2. **It's still SVG**, so pptxgenjs discarded it under Node regardless (see
   Summary) — this alone guaranteed "does not render at all" even if
   problem 1 were fixed.

### Fix (`src/latex/index.js`, full rewrite)

Replaced the KaTeX+foreignObject approach with **MathJax's headless SVG
output** (`mathjax-full`, `liteAdaptor`) — no DOM, no browser, no external
fonts required. MathJax converts LaTeX directly to pure `<path>` glyph
outlines, which `sharp` rasterizes correctly to a real PNG at high density
(default 90px/ex ≈ crisp on a projector). The color of the glyphs is
threaded through from the active theme's body color, so formulas stay
legible on dark themes (verified: dark theme's `CBD5E1` body color produces
matching glyph pixel color in the rendered PNG).

Malformed LaTeX doesn't crash MathJax (it renders its own inline error
annotation); a `try/catch` around the whole pipeline still exists as a
last-resort safety net that renders a small red "LaTeX error" PNG rather
than throwing and aborting the whole export.

### Bonus fix — inline `$...$` math was leaking raw placeholder text

`src/parser/index.js` replaced inline math with a
`[MATH:<base64>:MATH]`-style placeholder token, but **nothing in the
codebase ever consumed that token** for inline (non-whole-block) math —
`stripHtml()` only strips real HTML tags, so the literal placeholder text
was appearing verbatim in slide paragraphs. Fixed by:

- A block that is *entirely* one formula (`$x^2$` alone on its own line) is
  now promoted to its own rendered `math` element, same as `$$...$$`.
- A formula genuinely embedded mid-sentence is resolved to its plain LaTeX
  source text (pptxgenjs text runs can't embed an image mid-line, so a
  glyph-accurate inline render isn't achievable without a much larger
  architecture change — this is called out in the README).

## Validation performed

- Unit-level: rendered mermaid diagrams and LaTeX formulas in isolation,
  verified real PNG output (correct non-placeholder dimensions), verified
  colored/dark-theme output via pixel sampling.
- Integration: ran the full CLI against `samples/demo.md` (2 mermaid
  diagrams, 1 display formula, inline formulas mixed in prose), unzipped
  the resulting `.pptx`, and confirmed:
  - All embedded media are real PNGs (not mislabeled SVG).
  - Diagram images visually match the source Mermaid definitions.
  - The formula image visually matches the source LaTeX.
  - No `[MATH:`/`[DISPLAYMATH:`/base64 text leaked into any slide.
  - Dark theme's formula glyph color matches the theme's body color.
- Regression: repeated the full build across all 4 themes and with the
  `--toc` flag from a clean `npm install`.
- Failure-path: temporarily hid `mmdc` from `PATH` and confirmed (a) a
  clear, specific warning is now printed explaining why, and (b) the
  fallback placeholder is a real, valid PNG rather than a broken-image icon.

## Dependency changes

- Removed: `katex` (no longer used).
- Added: `mathjax-full` (headless LaTeX → SVG, no browser required).
- `sharp` was already a declared dependency but was unused by the diagrams
  and latex modules; both now use it, consistent with its existing use in
  `src/utils/images.js`.
