# Rewrite: md2ppt → slidecraft, a presentation compiler

## Summary

Restructured the tool from a direct Markdown → PPTX converter into a
"presentation compiler" with clearly separated stages, and renamed the
package to `slidecraft` (kept the old `md2ppt.config.json` filename working
as a fallback). Motivation: turn existing course/lecture content into a
finished deck in minutes, with enough structure (directives, semantic
slides) that the output doesn't look like a bullet-point dump.

```
Markdown → Presentation AST → Semantic classifier → Layout engine
         → (Theme engine + Diagram plugins) → PptxGenJS renderer → .pptx
```

## New modules

- `src/ast` — Presentation/Slide/Block AST shape (JSDoc typedefs + a slide factory).
- `src/directives` — generalized the old ad-hoc `:::notes`/`:::callout`
  fence handling into a reusable extraction mechanism (fence-aware, so a
  directive's own body can safely contain a lone `---` — columns/grid use
  that as their internal separator). Added directive types: `:::columns`,
  `:::grid`, `:::chart`, `:::quiz`, `:::gallery`, `:::walkthrough`,
  `:::timeline`, `:::video`.
- `src/semantic` — classifies a parsed slide into `agenda`/`timeline` when
  it matches a heuristic (title + shape), independent of layout/rendering.
- `src/layout` — extracted `paginateBody`/`estimateElementHeight`/the flow
  pagination loop/`detectLayout`'s heuristics out of the renderer
  (behavior-preserving), plus new planning for every new template.
- `src/plugins` — a common diagram-plugin interface; Mermaid moved here
  unchanged, plus new PlantUML/Graphviz/D2 plugins (same
  shell-out-with-graceful-placeholder-fallback pattern already proven out
  for Mermaid, and same "always return a real PNG, never SVG" discipline
  documented below).
- `src/render/pptxgenjs` — replaced `src/ppt/renderer.js`'s per-slide
  `addChrome()` calls with real **Slide Masters** (`defineSlideMaster`):
  logo/footer/slide-number are now defined once per deck and inherited via
  `addSlide({ masterName })`, not redrawn by hand on every slide. Also adds
  native PPTX charts (`addChart`, not a rasterized image), internal slide
  links (agenda items jump to their section via `hyperlink: {slide: N}`),
  and embedded media (`addMedia`, including YouTube links).
- `src/compile.js` — renamed from `src/renderer/index.js`; same pipeline,
  new name to match the "compiler" framing.

## Bug found and fixed during the rewrite

`splitBlocks()` (now in `src/parser/index.js`) only ever flushed a heading
into its own block when the *next* line looked like a boundary on its own
merits (another heading, a list, a table, …). A heading directly followed
by a paragraph or image with **no blank line** between them — a completely
natural pattern inside a `:::columns`/`:::grid` segment, e.g. `### Fast\nMinutes,
not hours.` — silently merged into the heading's own block, and the heading
regex only ever captures its first line, so the paragraph vanished
entirely. Fixed by making a heading always a solitary single-line block: once
`current` is just a heading, the next non-blank line is unconditionally a
new block.

## Encoding pitfall hit while relocating code

`PLACEHOLDER_MARK` (the private-use-area marker used to protect
escaped/math/pipe/directive placeholder tokens from being misread as real
markup) is a literal U+E000 character embedded directly in the source. Read
tool → Write tool round-tripping of that invisible character silently
dropped it down to an empty string in two files, which turned
`` `${PLACEHOLDER_MARK}(\d+)${PLACEHOLDER_MARK}` `` into the regex `(\d+)` —
matching *any* digit in the entire document and mangling it through
`String.fromCharCode`. Fixed by writing the character as an explicit
`""` escape sequence instead of a literal invisible glyph, so it can't
silently regress the same way again. Caught by the existing "a stray '<'
that is not a recognized tag" parser test.

## Bug found building the full feature-tour sample

`samples/feature-tour.md` (a comprehensive one-slide-per-feature demo added
after the rewrite) surfaced a second pre-existing bug in the same
"lone heading" heuristic: a heading directly followed by exactly one more
short line (heading, blank, content — three raw lines total) was always
read as "section divider + subtitle" text, even when that one line was a
real content block — a lone image or blockquote — rather than actual
subtitle prose. `# Full-Bleed Image\n\n![x](x.png)` and
`# Da Vinci\n\n> Simplicity is the ultimate sophistication.` both silently
lost their entire body this way. Fixed in `src/parser/index.js` by checking
whether the candidate "subtitle" line looks like plain text before treating
it as one — an image, blockquote, table row, list item, sub-heading, code
fence, or directive placeholder now always parses as real body content
instead, regardless of the raw line count.

## Validation performed

- Full existing test suite adapted to the new module layout/AST shape
  (`slide.body` → `slide.blocks`) — all pre-existing behavior (slide
  splitting, tables, lists, inline formatting, math, callouts, pagination,
  themes) still passes.
- Added new suites: `test/directives.test.js`, `test/semantic.test.js`,
  `test/layout.test.js`, `test/plugins.test.js` (diagram-plugin fallback
  paths, verified to always return real PNG bytes, never SVG).
- Built `samples/showcase.md` exercising every new directive/semantic
  template, converted it across themes, and inspected the unzipped `.pptx`:
  correct slide count (including one physical slide per code-walkthrough
  step), a real `ppt/charts/chart1.xml` + embedded worksheet for `:::chart`
  (confirming it's a native chart, not an image), working internal
  slide-link relationships for agenda → section jumps, and slide-master-
  driven footer/logo/page-number appearing on the linked slideLayout rather
  than being redrawn per slide.

---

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

# Fix: code color contrast, Mermaid/PlantUML false-"not installed", packaging

## Summary

Three unrelated problems reported together: code blocks were hard to read
on some themes, Mermaid/PlantUML sometimes reported as missing when they
were actually installed, and there was no lean, GitHub-installable package
shape (everything — tests, samples, sample `.pptx` output — shipped in a
plain `npm install -g .`).

## Bug 1 — Code block syntax colors were unreadable on light themes

`src/syntax/index.js` mapped every highlight.js token class to one fixed
palette modeled on VS Code's dark theme (`hljs-operator`/`hljs-punctuation`
→ `D4D4D4`, a light gray; several string/attr colors in the `9CDCFE`/
`CE9178` family). That's fine against the `dark` theme's near-black code
card, but `minimal`/`professional`/`academic`/`modern` all draw code on a
light card (`theme.colors.codeBackground`) — against which light-gray
operators and pale yellows/blues are barely legible.

Fix (`src/syntax/index.js`, `src/render/pptxgenjs/blocks.js`,
`src/utils/color.js`):
- Added a second palette, `SYNTAX_LIGHT` (GitHub Light-ish), tuned for
  ≥4.5:1 contrast against a white/near-white background.
- `highlightCode(code, lang, palette)` now takes the palette as a
  parameter instead of hardcoding one.
- `blocks.js` picks `SYNTAX_DARK` vs `SYNTAX_LIGHT` per render, based on
  the *code block's own* background luminance (`isDarkHex`, new shared
  helper in `src/utils/color.js`) — not the overall theme name, so a
  custom `--theme-file` with a light `codeBackground` gets the right
  palette automatically too.
- `src/plugins/d2.js`'s local `isDarkBackground()` duplicate was replaced
  with the same shared `isDarkHex()` helper.
- Bonus: inline `` `code` `` (in paragraphs/lists/blockquotes) previously
  only switched font, with no color at all — it now gets a themed
  accent-colored, background-tinted "pill" (`highlight` run option), the
  same visual language as the fenced code block card, via a new
  `codeStyle` param on `htmlToRuns()` (backward compatible: still accepts
  a bare font-face string for callers that don't want the extra styling,
  e.g. callouts, which sit on their own colored background already).

## Bug 2 — PlantUML reported as "not installed" when it was working fine

`checkCliAvailable("plantuml", ["-version"])` treated any non-zero exit
code as "not available". Reproduced with PlantUML 1.2020.02 + Graphviz 14:
`plantuml -version` prints its full version banner correctly, then exits
**254** anyway, purely because of an unrelated `Warning: cannot determine
dot version` against that Graphviz version — `-tpng` rendering itself
exits 0 and works. The exit-code check was a false negative for an
installed, working tool.

Fix (`src/plugins/shell.js`, `src/plugins/plantuml.js`): `checkCliAvailable`
now accepts an optional `isAvailable(result)` predicate to override the
default "exited 0" check; PlantUML's availability check now looks for its
own version banner (`/plantuml version/i`) in stdout instead of trusting
the exit code.

## Bug 3 — Mermaid reported an opaque error when Puppeteer's browser was missing

`mmdc --version` (used for the availability check) never touches the
headless browser, so `mmdc` correctly reported as installed — the actual
failure only showed up as a raw Puppeteer stack trace on the first real
render: `Could not find chrome-headless-shell`. Root cause: `npm i -g
@mermaid-js/mermaid-cli` installs the CLI, but Puppeteer's own ~200MB
Chromium download is a separate postinstall step that silently doesn't run
under a lot of common conditions (global install, CI, `--ignore-scripts`,
restricted network, `allow-scripts` config blocking it — confirmed hitting
exactly this while testing the fix here).

Fix (`src/plugins/mermaid.js`): render failures are now inspected for that
specific signature, and:
1. The warning names the real cause and the real fix directly (`npx
   puppeteer browsers install chrome-headless-shell` /
   `PUPPETEER_EXECUTABLE_PATH`) instead of leaking a raw stack trace.
2. Before giving up, a system-installed Chrome/Chromium is searched for
   (`PUPPETEER_EXECUTABLE_PATH`/`CHROME_PATH`/`CHROMIUM_PATH` env vars,
   common install paths, then `google-chrome(-stable)`/`chromium(-browser)`/
   `chrome` on PATH, resolved to an absolute path since Puppeteer's
   `executablePath` does its own `existsSync` check rather than searching
   PATH itself) and used as a fallback `executablePath`, retried once.
3. If that fallback browser is specifically a **snap-packaged** `chromium`
   (Ubuntu's default) and fails with `net::ERR_ACCESS_DENIED`, the warning
   names that specifically — snap's own sandbox blocks headless local-file
   navigation independent of Puppeteer's `--no-sandbox` flag, so telling
   the user to reinstall `mmdc` wouldn't have helped.

## Packaging: bin/ entry point + lean installs

- Added `bin/slidecraft.js`, a thin `import "../src/cli/index.js"`
  wrapper — the conventional npm package shape (a stable file at `bin/`
  regardless of how `src/` is organized). `package.json`'s `"bin"` now
  points there instead of directly at `src/cli/index.js`.
- Added `package.json`'s `"files"` allowlist (`bin`, `src`, `README.md`,
  `CHANGES.md`, `LICENSE`) plus `.npmignore` as a fallback for older npm —
  a plain `npm install -g .` or `npm install -g github:tikayere/md2ppt` no
  longer pulls in `test/`, `samples/`, `idea.md`, or stray `.pptx` files.
  Verified with `npm pack` + a real `npm install -g <tarball>` into a
  scratch prefix, then running the installed `slidecraft` binary
  end-to-end.
- Added `repository`/`bugs`/`homepage` fields pointing at the GitHub repo.

## Validation performed

- Full `npm test` suite (94 tests) still green.
- `npm pack` → `npm install -g <tarball>` into a scratch prefix → ran the
  installed `slidecraft` binary on a fresh `.md` file, confirmed the
  output `.pptx` and that only the intended files were packed.
- Extracted and diffed the raw slide XML for `minimal` vs `dark` themes'
  code blocks — confirmed `SYNTAX_LIGHT`/`SYNTAX_DARK` colors show up
  correctly per theme, and that inline code now carries both a
  `<a:solidFill>` and `<a:highlight>`.
- Reproduced both the PlantUML false-negative and the Mermaid missing-
  browser failure locally before fixing, confirmed both now succeed (or,
  for Mermaid without a real Chromium available at all, fail with the new
  specific/actionable message instead of the old opaque one).

# Fix: list/bullet styling and spacing

## Summary

Bullet lists, numbered lists, task lists, paragraphs, quotes, and
callouts all had zero explicit line-spacing (PowerPoint's cramped
single-spacing default) and one flat, undifferentiated 4pt gap after
every list item regardless of nesting — sub-bullets looked like new
top-level points, and `theme.spacing.lineHeight` (defined by every
built-in theme) was dead configuration, never actually read anywhere in
the renderer.

## Bug — nested bullets silently lost their custom glyph

Initial attempt at per-level bullet glyphs (`•` for top level, `◦` for
nested) passed pptxgenjs `{ type: "bullet", characterCode: "25E6" }`.
pptxgenjs's own paragraph-property XML generator only special-cases
`bullet.type === "number"`; any other truthy `type` (including the very
value its own TypeScript types suggest, `"bullet"`) short-circuits before
the code ever looks at `characterCode`, silently dropping the bullet
character and its indent entirely. Fix: omit `type` for glyph bullets —
`type` is only needed (and only handled) for numbered lists; `bullet` is
already pptxgenjs's default when `type` is absent. Caught by extracting
and inspecting the generated `<a:pPr>`/`<a:buChar>` XML directly, not by
trusting the library's own type declarations.

Fix (`src/render/pptxgenjs/blocks.js`, `src/layout/index.js`,
`src/themes/index.js`):
- `theme.spacing.lineHeight` is now actually wired in, via pptxgenjs's
  `lineSpacingMultiple`, on every wrapped-text block (paragraph, list,
  tasklist, quote, callout). Recalibrated the built-in themes' value from
  1.4 (never tested, since nothing read it) down to 1.15 — enough to stop
  lines feeling glued together without the deck feeling airy/sparse.
- `src/layout/index.js`'s per-line height estimates (used for pagination)
  now scale by that same `lineHeight` factor, so turning on real line
  spacing doesn't cause text to silently overflow the box a slide's worth
  of pagination math assumed was single-spaced.
- List items now get a per-level bullet glyph (`•` top level, `◦` nested
  one level, `–` two-plus) instead of every level sharing one glyph and
  leaning on indentation alone to show hierarchy.
- Nested list items render at 92% of the body font size and with a
  tighter `paraSpaceBefore` (3pt vs. 8pt for a new top-level point) — subs
  now read as detail grouped under their parent instead of a peer point.
- Task list items: swapped the old ✓/○ glyphs for ☑/☐ checkbox glyphs,
  and swapped which state gets the accent color — checked/done items now
  fade to `theme.colors.muted` (+ strikethrough) while open items keep
  full body-text weight, matching the usual "done items recede" reading
  order (previously done items were the ones drawn in the loud accent
  color, backwards from that convention).

## Validation performed

- Full `npm test` suite (94 tests) still green.
- Rendered a real `.md` file exercising top-level/nested bullets, ordered
  lists with a nested sub-bullet, and a checked/unchecked task list;
  unzipped the resulting `.pptx` and inspected the raw slide XML —
  confirmed `<a:buChar>` glyphs per level, `<a:buAutoNum>` for ordered
  items, `<a:lnSpc>` at 115%, and per-item `<a:spcBef>`/`<a:spcAft>` all
  match the intended values, and that task-list glyphs/colors/strike
  render as designed.

# Feature: table layout options, preview PNGs, weighted columns/grid, theme tooling, snapshot tests

## Summary

Six follow-on improvements, most stemming directly from questions raised
while fixing list/bullet spacing (previous section): what else needed
theme-depth polish (tables), how to actually *see* a rendered deck without
opening PowerPoint (preview), how to give one column more room than its
siblings (weights), how to stop a custom `--theme-file` from silently
ignoring a typo'd key (theme init/validate + JSON Schema), and how to catch
this whole class of "renders without throwing but looks wrong" bug
automatically going forward (snapshot tests). Speaker notes (`:::notes`)
were already fully implemented from an earlier pass — confirmed still
working, no changes needed there.

## `:::table` directive — compact/zebra layout options

Plain GFM tables (`| a | b |`) are unaffected. Wrapping one in
`:::table compact zebra=false ... :::` (`src/parser/index.js`'s new
`"table"` directive case, reusing the existing `parseTable()` GFM parser)
sets `compact` (tighter row height, slightly smaller type — for a table
with more rows than the theme default comfortably fits) and/or `zebra`
(off = flat background instead of the default alternating-row tint).
`src/layout/index.js`'s table height estimate and pagination row-count math
both account for `compact`'s shorter row height, so pagination stays
accurate.

## Table/code/callout "card" backdrop + shadow — theme depth

`renderTableElement` (`src/render/pptxgenjs/blocks.js`) now draws a
rounded-rect backdrop behind the table (same "elevated surface" language
already used for code blocks and callouts) instead of the gridlines
floating directly on the slide background. All three (`code`, `table`,
`callout`) now share a consistent subtle drop shadow.

## Weighted `:::columns`/`:::grid`

`:::columns weights="2,1"` / `:::grid weights="3,1"` (parsed by a new
`parseWeights()` in `src/parser/index.js`, accepting either the `weights=`
attribute or a bare positional comma-list like `:::columns 2,1`) sizes
columns unevenly instead of always splitting the row equally —
`planColumns`/`planGrid` (`src/layout/index.js`) now compute widths
proportional to each column's weight (missing/zero entries default to an
even share of 1). Verified directly in the render snapshot tests below:
`weights="2,1"` produces column widths in exactly a 2:1 EMU ratio.

## Slide preview PNGs (`--preview`, `slidecraft preview <file>`)

New `src/preview/index.js`: converts a generated `.pptx` to per-slide PNGs
via headless LibreOffice (`soffice --headless --convert-to pdf`, since
LibreOffice's own `--convert-to png` only ever produces the first slide —
going through PDF first and splitting with `pdftoppm` is the standard
workaround) so a deck can be eyeballed without opening PowerPoint/
LibreOffice/Keynote. Follows the same "detect the optional tool, degrade
gracefully with a specific actionable message" pattern established for
Mermaid/PlantUML: missing LibreOffice never fails the compile, just skips
the preview with a named reason; missing `pdftoppm` (poppler-utils) still
produces a result, just one combined PDF instead of individual PNGs.

Bug caught during testing, same class as the Mermaid/PlantUML false-negative
fixes: the shared `findExecutable()` helper (new `src/utils/cli.js`,
factored out of `src/plugins/mermaid.js`'s existing Chrome-detection logic)
originally always probed with `<cmd> --version` — which works for
`soffice`/Chrome but not `pdftoppm`, whose CLI has no long-option parsing
and reads `--version` as a (nonexistent) input filename, exiting nonzero.
`findExecutable()` now takes a `versionFlag` override (`pdftoppm` uses
`-v`); caught not by inspection but by actually running the detection
against the real `pdftoppm` binary and getting a false "not installed"
before the fix.

## `slidecraft theme init` / `theme validate` + JSON Schema

A hand-written `--theme-file` JSON silently ignores an unrecognized key —
`{...base.colors, ...custom.colors}` just spreads it in and moves on, so a
typo like `"codeBackgorund"` parses fine and quietly does nothing. New
`src/themes/scaffold.js`:
- `slidecraft theme init my-brand.json --extends professional` writes a
  file with every real key already filled in from the extended theme's
  actual values — nothing to misspell when starting from scratch.
- `slidecraft theme validate my-brand.json` checks an existing file's keys
  (top-level, `colors`, `fonts`, `sizes`, `spacing`) against the real theme
  shape and flags anything unrecognized, plus non-hex color values and an
  `extends` that isn't a real built-in theme.

Also added `schemas/theme.schema.json` — the same shape as a standalone
JSON Schema, for editors/tools that want inline validation without
installing slidecraft itself. Added to `package.json`'s `files` allowlist
so it actually ships.

## Render-XML snapshot tests

New `test/snapshot.test.js` + `test/fixtures/snapshot/*.md`: renders a
handful of fixture decks (nested/ordered/task lists, code blocks under two
themes, tables, weighted columns, weighted grid, quote+callout) and diffs
the actual generated slide XML against a committed baseline. This is a
tripwire for exactly the kind of bug the list-spacing pass turned up (see
previous CHANGES.md section) — pptxgenjs silently dropping a bullet glyph
it didn't like the shape of, a paragraph-spacing value landing on the wrong
run — where the deck still "renders fine" and no existing text-content
assertion would ever catch it. A failure means "the output changed", not
necessarily "the output is wrong"; `UPDATE_SNAPSHOTS=1 npm test` regenerates
the baselines after a reviewed, intentional change.

## Validation performed

- Full `npm test` suite: 134 tests (was 94), 0 failures. New coverage:
  `test/snapshot.test.js` (9), `test/parser.test.js` additions for
  weights/`:::table` (7), `test/themes-scaffold.test.js` (9),
  `test/preview.test.js` (5), `test/utils-cli.test.js` (10).
- Real end-to-end CLI runs: weighted columns/grid, `:::table compact
  zebra=false`, `slidecraft theme init`/`validate` (including a
  deliberately typo'd file to confirm it's actually caught), `slidecraft
  --preview` and `slidecraft preview <file>` on a machine with no
  LibreOffice installed (confirms the graceful-skip path — the compile
  itself still succeeds).
- `renderPreview()`'s actual conversion pipeline (spawn `soffice`, locate
  `<stem>.pdf` in `--outdir`, split with `pdftoppm`, copy results out) was
  exercised end-to-end against a fake `soffice` script standing in for
  LibreOffice (not installed on this machine) plus the real `pdftoppm`
  binary — not just asserted against in isolation.
- `npm pack` confirmed `schemas/theme.schema.json`, `src/preview/`,
  `src/themes/scaffold.js`, and `src/utils/cli.js` are all included in the
  published tarball.
- Weighted columns/grid verified by reading the actual EMU widths back out
  of a rendered `.pptx`: `weights="2,1"` → exactly a 2:1 column-width ratio.
