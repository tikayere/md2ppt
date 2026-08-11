# slidecraft

A **presentation compiler**: turn Markdown (plus a small set of directives)
into a polished PowerPoint deck — from course notes to a finished `.pptx` in
minutes, not hours.

```bash
slidecraft lecture.md
```

Pipeline: `Markdown → Presentation AST → Theme + Layout Engine + Diagram
Plugins → PptxGenJS renderer → .pptx`. Parsing, layout, and rendering are
separate stages (see [Architecture](#architecture) below), so adding a new
slide type or diagram engine doesn't mean rewriting the whole tool.

---

## Features

- **5 built-in themes** — Minimal, Professional, Dark, Academic, Modern Gradient — plus fully custom JSON themes
- **Slide Masters** — logo/footer/page-number are defined once per deck (a real, reusable PowerPoint layout you can tweak afterward in PowerPoint itself), not redrawn on every slide
- **Directives** for structure Markdown alone can't express — `:::columns`, `:::grid`, `:::chart`, `:::quiz`, `:::gallery`, `:::walkthrough`, `:::timeline`, `:::video` (see [Directives](#directives) below)
- **Semantic slides** — a slide titled "Agenda"/"Outline" with a list, or "Timeline" with `year — text` lines, is automatically drawn with a designed layout instead of a generic bullet list
- **Native PPTX charts** (`:::chart`) — a real, editable PowerPoint chart, not a screenshot
- **Internal slide links** — agenda items are clickable and jump straight to their matching section slide
- **Diagrams** — Mermaid, PlantUML, Graphviz, and D2, each rendered through an interchangeable plugin (see [Diagrams](#diagrams))
- **LaTeX math** — inline `$...$` and display `$$...$$`, rendered as crisp vector-quality images via MathJax
- **Syntax highlighting** — JS, TS, Python, Go, Rust, Java, C#, SQL, Bash, YAML, JSON, … — with a dedicated light-background and dark-background color palette, chosen per-theme so text never comes out low-contrast against the code block's own background; inline `` `code` `` gets a matching tinted pill instead of just switching font
- **Code walkthroughs** (`:::walkthrough`) — narrate through one snippet step by step, each step highlighting the relevant lines
- **Tables** — GFM tables with styled headers, alternating rows, content-proportional column widths, automatic "(cont.)" pagination, an elevated "card" backdrop matching code blocks/callouts, and an optional `:::table compact zebra=false` directive for denser data or a flat (non-striped) look
- **Callout blocks** — `:::info`, `:::warning`, `:::success`, `:::danger`
- **Image galleries** (`:::gallery`) — an automatic grid instead of one image per slide
- **Videos** (`:::video`) — embed a local file or a YouTube link
- **Weighted columns/grid** — `:::columns weights="2,1"` / `:::grid weights="3,1"` for a wide-code-next-to-narrow-caption layout instead of always-equal shares
- **Overflow pagination** — a slide with more content than fits automatically continues onto an auto-generated "(cont.)" slide instead of silently truncating
- **Speaker notes** — `:::notes` blocks become PowerPoint presenter notes (quiz slides also get the correct answer written into presenter notes automatically)
- **Slide previews** — `--preview` renders the generated deck to per-slide PNGs (via LibreOffice) alongside the `.pptx`, so you can see the result without opening PowerPoint
- **Watch mode** — `--watch` for live reload (regenerates the preview too, if `--preview` is on)
- **Custom theme tooling** — `slidecraft theme init` scaffolds a fully-populated theme JSON file to edit, `slidecraft theme validate` catches typo'd/unknown keys that would otherwise fail silently
- **Config file** — `slidecraft.config.json`

---

## Installation

```bash
npm install -g .
```

Straight from GitHub, no local clone needed:

```bash
npm install -g github:tikayere/md2ppt
```

Or run without installing:

```bash
node bin/slidecraft.js input.md
```

### Optional: diagram tools

Each diagram engine is an independent, optional CLI tool. Without it, its
fenced code blocks render as a styled placeholder explaining what's missing
— never a hard failure, never a silently broken deck.

| Fence | Engine | Install |
|---|---|---|
| ` ```mermaid ` | [Mermaid](https://mermaid.js.org/) | `npm i -g @mermaid-js/mermaid-cli` |
| ` ```plantuml ` | [PlantUML](https://plantuml.com/) | Java + a `plantuml` command on PATH (e.g. `choco install plantuml` / `brew install plantuml`) |
| ` ```dot ` / ` ```graphviz ` | [Graphviz](https://graphviz.org/) | `choco install graphviz` / `brew install graphviz` / `apt install graphviz` |
| ` ```d2 ` | [D2](https://d2lang.com/) | see [d2lang.com/tour/install](https://d2lang.com/tour/install) |

If a tool is installed but rendering still fails, run with `--verbose` to
see the real underlying error instead of just the placeholder. Two gotchas
account for most of these:

- **Mermaid installed but diagrams still don't render.** `npm i -g
  @mermaid-js/mermaid-cli` installs the `mmdc` CLI itself, but `mmdc` drives
  a *separate* headless Chromium that Puppeteer normally downloads on
  install — a step that silently fails to run under a global/CI install, a
  sandboxed/root environment, restricted network access, or with
  `PUPPETEER_SKIP_DOWNLOAD`/`--ignore-scripts` set. `mmdc --version` doesn't
  touch that browser at all, so the CLI itself checks out fine and the gap
  only shows up on the first real render. Fix with:
  ```bash
  npx puppeteer browsers install chrome-headless-shell
  ```
  or point `PUPPETEER_EXECUTABLE_PATH` at a Chrome/Chromium you already
  have. slidecraft also tries an already-installed system Chrome/Chromium
  automatically before giving up — except a **snap-packaged** `chromium`
  (Ubuntu's default), whose own sandbox blocks headless local-file access
  independent of anything slidecraft or Puppeteer does; install a non-snap
  Chrome/Chromium, or use the `npx puppeteer` command above, in that case.
- **PlantUML installed but reported as missing.** Some PlantUML/Graphviz
  version combinations make `plantuml -version` itself exit non-zero (e.g.
  a "cannot determine dot version" warning) even though PlantUML renders
  fine — slidecraft checks for PlantUML's own version banner in the output
  rather than trusting that exit code, so this shouldn't happen anymore,
  but if it does, `--verbose` will show the real reason.

---

## CLI Usage

```bash
# Basic conversion
slidecraft presentation.md

# Specify output file
slidecraft presentation.md -o slides.pptx

# Choose a theme
slidecraft presentation.md --theme dark

# Fully custom theme (colors/fonts), layered over a built-in base
slidecraft presentation.md --theme-file brand.json

# List available themes
slidecraft --list-themes

# 16:9 layout (default)
slidecraft presentation.md --layout wide

# 4:3 layout
slidecraft presentation.md --layout standard

# Generate a table-of-contents / agenda slide (clickable, jumps to sections)
slidecraft presentation.md --toc

# Custom accent color
slidecraft presentation.md --accent-color "#0D9488"

# Reveal the correct option on ":::quiz" slides
slidecraft presentation.md --quiz-answers

# Watch mode (auto-regenerate on save)
slidecraft presentation.md --watch

# Also render slide preview PNGs alongside the .pptx (requires LibreOffice)
slidecraft presentation.md --preview

# Verbose output
slidecraft presentation.md --verbose
```

### Slide previews

`--preview` renders every slide of the generated deck to a PNG (via headless
LibreOffice + `pdftoppm`), written to `<output>.preview/` by default — a
quick way to eyeball the result without opening PowerPoint/LibreOffice/
Keynote. Combine with `--watch` to get a refreshed preview on every save.

```bash
slidecraft presentation.md --preview          # → presentation.preview/slide-1.png, …
slidecraft presentation.md --preview ./shots  # custom output dir
```

Needs LibreOffice (`soffice`/`libreoffice`) on the machine — install it
(e.g. `apt install libreoffice-impress`, `brew install --cask libreoffice`)
or point the `SLIDECRAFT_SOFFICE` env var at its binary. Without `pdftoppm`
(part of `poppler-utils`) you still get a result, just one combined PDF
instead of individual PNGs. Missing either tool never fails the compile
itself — you get a warning naming exactly what's missing, same as the
Mermaid/PlantUML fallback behavior above.

You can also preview a `.pptx` you already have (e.g. one hand-edited in
PowerPoint afterward) without recompiling:

```bash
slidecraft preview existing-deck.pptx
slidecraft preview existing-deck.pptx -o ./shots
```

### Custom theme helpers

```bash
# Scaffold a fully-populated theme JSON file to edit
slidecraft theme init my-brand.json --extends professional

# Check a theme file for unknown/misspelled keys before you spend time
# wondering why an edit had no effect
slidecraft theme validate my-brand.json
```

See [Custom themes](#custom-themes) below for the file format itself.

---

## Themes

| Name           | Description                                    |
|----------------|------------------------------------------------|
| `minimal`      | Clean white background, blue accents           |
| `professional` | Corporate navy and gold with Cambria headings  |
| `dark`         | Premium dark background with cyan accents      |
| `academic`     | Scholarly warm tones with serif fonts          |
| `modern`       | Teal-to-blue contemporary palette              |

### Custom themes

Point `--theme-file` at a JSON file. Only specify what you want to change —
everything else is inherited from `extends` (defaults to `minimal`):

```json
{
  "extends": "professional",
  "colors": { "accent": "#0D9488", "title": "#0F172A" },
  "fonts": { "title": "Georgia", "body": "Georgia" }
}
```

A typo'd/unrecognized key (`"codeBackgorund"`, say) doesn't error — it's
silently ignored, since custom colors just get spread on top of the base
theme's — so a hand-written file can look right and quietly do nothing.
Two ways to avoid that:

- `slidecraft theme init my-brand.json --extends professional` scaffolds a
  file with every real key already filled in from `professional`'s actual
  values, so there's nothing to misspell — you're only ever editing values.
- `slidecraft theme validate my-brand.json` checks an existing file's keys
  (top-level, `colors`, `fonts`, `sizes`, `spacing`) against the real theme
  shape and flags anything unrecognized.

[`schemas/theme.schema.json`](schemas/theme.schema.json) is the same shape
as a standalone JSON Schema, for editors/tools that want inline validation
without invoking slidecraft itself.

Every theme also carries `spacing.lineHeight` (default `1.15` on every
built-in theme) — the line-spacing multiple applied to wrapped paragraphs,
list items, quotes, and callouts. Raise it for a more open, airy feel;
lower it (towards `1.0`) for denser slides.

---

## Markdown Syntax Guide

### Slide splitting

Slides split automatically on `---` or `<!-- slide -->`. The **first `#
Heading`** becomes the title slide. Subsequent lone `# Headings` with no
body text become section dividers.

### Speaker notes

```markdown
:::notes
This is a presenter note. Not shown on the slide.
:::
```

### Callout blocks

```markdown
:::info
Informational message.
:::

:::warning
Something to watch out for.
:::
```

`:::success` and `:::danger` also work. Any other directive word that
isn't recognized below is treated as a callout too, so `:::tip` renders
with that as its type label.

---

## Directives

Every directive follows the same shape — an opening `:::type` line
(optionally with attributes), a body, and a closing `:::` on its own line.

### `:::columns` — side-by-side content

```markdown
:::columns
## What we tried

- Manual slide layout
- Hours per deck

---

## What changed

- Markdown → deck in minutes
- Reusable themes
:::
```

Each segment (split on a lone `---`) becomes one column, parsed as full
Markdown — headings, lists, images, anything.

Columns split evenly by default; give one column more room with `weights`
(a comma list, one number per column, missing/zero entries fall back to an
even share):

```markdown
:::columns weights="2,1"
A wide code column…
---
…next to a narrow caption column.
:::
```

### `:::grid` — a card grid

```markdown
:::grid cols=3
### Fast

Minutes, not hours.

---

### Themed

Consistent branding.

---

### Flexible

Directives for real structure.
:::
```

`cols` is optional — omitted, it picks a roughly-square grid automatically.
Like `:::columns`, `weights="…"` sizes the grid's columns unevenly instead
of splitting the row equally.

### `:::table` — a table with layout options

A plain GFM table (`| a | b |`) already renders fine with the theme's
default styling — this directive is only for reaching past that default:

```markdown
:::table compact zebra=false
| Metric | Value |
|---|---:|
| Speed | 42 |
| Accuracy | 99% |
:::
```

- `compact` — tighter row height and slightly smaller type, for a table
  with more rows than the default comfortably fits.
- `zebra=false` — a flat background instead of the default alternating
  row tint.

### `:::chart` — a native, editable PowerPoint chart

```markdown
:::chart bar title="Revenue vs Cost ($M)"
,Revenue,Cost
Q1,3.2,1.1
Q2,4.1,1.4
Q3,5.0,1.8
:::
```

The first attribute is the chart type (`bar`, `line`, `pie`, `doughnut`,
`area`). The body is a small CSV: the header row names each series, and
each following row is one category with one value per series. This
produces a real `addChart()`-backed chart PowerPoint users can edit,
not a pasted-in image.

### `:::quiz` — a pop quiz slide

```markdown
:::quiz
Which planet is closest to the sun?
* Mercury
- Venus
- Earth
:::
```

Prefix the correct option with `*` (everything else with `-`). The correct
answer is always written into speaker notes; pass `--quiz-answers` to also
highlight it on the slide itself (for a post-discussion reveal build).

### `:::gallery` — an image grid

```markdown
:::gallery cols=2
![Alt 1](a.png)
![Alt 2](b.png)
![Alt 3](c.png)
:::
```

### `:::walkthrough` — step through a code snippet

````markdown
:::walkthrough js
```js
function add(a, b) {
  return a + b;
}
```
@1-1 Define the function signature
@2 Return the sum of both arguments
:::
````

Produces one slide per `@line` / `@from-to` marker, each highlighting the
referenced lines and dimming the rest — a step-by-step narration of one
snippet instead of a single static code block.

### `:::timeline` — a drawn timeline

```markdown
:::timeline
2022 Started the project
2023 Reached 100 customers
2024 Series A funding
:::
```

Renders as a horizontal timeline (≤ 6 items) or a vertical one (more items),
built from shapes — not just a bullet list. A slide titled exactly
"Timeline" with `marker text` list items gets this treatment automatically
even without the directive.

### `:::video` — embedded media

```markdown
:::video
https://www.youtube.com/watch?v=dQw4w9WgXcQ
:::
```

A YouTube/youtu.be link embeds as an online video; anything else is treated
as a local video file path (resolved the same way images are).

### Semantic slides (no directive needed)

A slide titled **Agenda** / **Outline** / **Contents** whose only content is
a list is automatically drawn as a designed agenda — and its items are
clickable, jumping straight to the matching section slide by title.

---

## Diagrams

````markdown
```mermaid
flowchart LR
  A --> B --> C
```
````

Same fenced-code-block convention for ` ```plantuml `, ` ```dot ` /
` ```graphviz `, and ` ```d2 `. Each diagram engine is rendered through its
own plugin (`src/plugins/`) and picks up the active theme's font, accent
color, and background so it blends into the slide rather than looking like
a pasted-in white box.

---

## LaTeX math

```markdown
Inline: the constant $T$ controls diversity.

Standalone (rendered as its own centered equation):
$$
\int_0^\infty e^{-x^2} dx = \frac{\sqrt{\pi}}{2}
$$
```

Formulas render to real vector-quality PNG images via MathJax — no external
LaTeX install, no headless browser required. A formula that is the *entire*
content of a line renders as its own centered equation image; a formula
*embedded inside a sentence* can't become an image (PPTX text runs can't
embed an image mid-line), so it degrades to its nearest plain-Unicode
reading instead (`\alpha_i^2` → `αᵢ²`).

---

## Tables, links, escaping, images

GFM column alignment (`:---`, `---:`, `:---:`) is honored; a literal pipe in
a cell is `\|`; a backslash escapes any punctuation character literally
(`\*not italic\*`); images are `![alt](src)`, local or remote, PNG/JPEG/SVG/
WebP/GIF. See `:::table` under [Directives](#directives) above for
`compact`/`zebra` layout options on top of a plain GFM table.

---

## Configuration File

Create `slidecraft.config.json` in your project root (the old
`md2ppt.config.json` filename still works too):

```json
{
  "theme": "minimal",
  "themeFile": null,
  "layout": "wide",
  "slideNumbers": true,
  "toc": false,
  "footer": "Acme Corp · Confidential",
  "logo": "./brand/logo.png",
  "accentColor": "#2563EB",
  "author": "Jane Smith",
  "title": "My Presentation",
  "quizAnswers": false
}
```

---

## Architecture

```
Markdown
    │
    ▼
Presentation AST        (src/ast, src/parser, src/directives)
    │
    ▼
Semantic classifier      (src/semantic — agenda/timeline detection)
    │
    ▼
Layout engine             (src/layout — geometry, pagination, per-template plans)
    │
    ├── Theme engine        (src/themes)
    ├── Diagram plugins      (src/plugins — mermaid/plantuml/graphviz/d2)
    ▼
PptxGenJS renderer          (src/render/pptxgenjs)
    ▼
.pptx
```

Parsing, layout, and rendering are independent stages: the parser only ever
emits AST blocks, the layout engine only ever computes geometry (`{x, y, w,
h}` per block, paginated into one or more physical slides), and the
renderer only ever draws what it's told. This is what lets a slide type
like `:::chart` or `:::walkthrough` get added without touching the
Markdown-parsing code, and would let a second renderer (HTML, PDF, …) reuse
the exact same AST and layout plans if one is added later.

---

## Project Structure

```
bin/
  slidecraft.js   Package entry point (what npm's "bin" field points at)
src/
  ast/            Presentation AST shape (JSDoc typedefs + slide factory)
  parser/         Markdown → Presentation AST
  directives/     Generic ":::type attrs\nbody\n:::" extraction + per-type parsers
  semantic/       Slide → semanticType classifier (agenda/timeline heuristics)
  layout/         planSlide(): geometry + pagination, independent of pptxgenjs
  plugins/        Diagram plugin interface + mermaid/plantuml/graphviz/d2
  latex/          MathJax → PNG (math formulas)
  syntax/         highlight.js code highlighting (light + dark syntax palettes)
  themes/         Theme definitions (colors, fonts, sizes) + scaffold.js (theme init/validate)
  preview/        .pptx → per-slide PNGs via headless LibreOffice (--preview)
  render/pptxgenjs/  Slide masters, per-template slide renderers, block drawers
  utils/          Images, config, logger, color helpers, cli.js (find-an-executable helpers)
  cli/            CLI implementation (Commander.js) — bin/slidecraft.js just imports this
  compile.js      Top-level pipeline: markdown → AST → theme → render → .pptx
schemas/          theme.schema.json — standalone JSON Schema for --theme-file
samples/          Sample Markdown files — feature-tour.md is a one-slide-
                  per-feature walkthrough of everything in this README;
                  showcase.md is a shorter directives-only demo
test/             node:test suite (+ fixtures/snapshot/ for the render-XML
                  snapshot tests — see Testing below)
```

`bin/`, `src/`, `schemas/`, `README.md`, `CHANGES.md`, and `LICENSE` are the
only things that actually ship in the published/installed package — see
`files` in package.json and `.npmignore`; `test/` and `samples/` stay in the
repo but never get pulled down by an end user's `npm install`.

---

## Testing

```bash
npm test
```

Runs on Node's built-in test runner (`node --test`). Covers the markdown
parser, directive extraction/parsing, semantic classification, the layout
engine's geometry and pagination, the LaTeX-to-Unicode fallback, theme
loading/scaffolding, diagram-plugin fallback paths, the slide-preview
pipeline, and end-to-end conversion — including a test that exercises the
real Mermaid rendering path (or its placeholder fallback if `mmdc` isn't
installed) and can take up to a minute.

`test/snapshot.test.js` additionally renders a handful of fixture decks
(`test/fixtures/snapshot/*.md`) and diffs the actual generated slide XML
(`<a:pPr>`/`<a:buChar>`/`<a:lnSpc>`/…) against a committed baseline in
`test/fixtures/snapshot/__snapshots__/`. This is a tripwire for the class of
bug that doesn't throw and doesn't fail a text-content assertion — pptxgenjs
silently dropping a bullet glyph it didn't like the shape of, a spacing
value landing on the wrong run, and so on — the deck still "renders fine",
it just looks wrong. A failure here means the output changed, not
necessarily that it's wrong: if the change is intentional, review it and
then

```bash
UPDATE_SNAPSHOTS=1 npm test
```

to regenerate and commit the updated `.snap` files.

---

## License

MIT
