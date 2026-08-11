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
- **Syntax highlighting** — JS, TS, Python, Go, Rust, Java, C#, SQL, Bash, YAML, JSON, …
- **Code walkthroughs** (`:::walkthrough`) — narrate through one snippet step by step, each step highlighting the relevant lines
- **Tables** — GFM tables with styled headers, alternating rows, content-proportional column widths, automatic "(cont.)" pagination
- **Callout blocks** — `:::info`, `:::warning`, `:::success`, `:::danger`
- **Image galleries** (`:::gallery`) — an automatic grid instead of one image per slide
- **Videos** (`:::video`) — embed a local file or a YouTube link
- **Overflow pagination** — a slide with more content than fits automatically continues onto an auto-generated "(cont.)" slide instead of silently truncating
- **Speaker notes** — `:::notes` blocks become PowerPoint presenter notes (quiz slides also get the correct answer written into presenter notes automatically)
- **Watch mode** — `--watch` for live reload
- **Config file** — `slidecraft.config.json`

---

## Installation

```bash
npm install -g .
```

Or run directly:

```bash
node src/cli/index.js input.md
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

If a tool is installed but rendering still fails (common in Docker/CI, where
the default user is root and a sandboxed browser/JVM can't start), run with
`--verbose` to see the real underlying error instead of just the placeholder.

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

# Verbose output
slidecraft presentation.md --verbose
```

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

Unchanged from before — see inline examples above. GFM column alignment
(`:---`, `---:`, `:---:`) is honored; a literal pipe in a cell is `\|`; a
backslash escapes any punctuation character literally (`\*not italic\*`);
images are `![alt](src)`, local or remote, PNG/JPEG/SVG/WebP/GIF.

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
src/
  ast/            Presentation AST shape (JSDoc typedefs + slide factory)
  parser/         Markdown → Presentation AST
  directives/     Generic ":::type attrs\nbody\n:::" extraction + per-type parsers
  semantic/       Slide → semanticType classifier (agenda/timeline heuristics)
  layout/         planSlide(): geometry + pagination, independent of pptxgenjs
  plugins/        Diagram plugin interface + mermaid/plantuml/graphviz/d2
  latex/          MathJax → PNG (math formulas)
  syntax/         highlight.js code highlighting
  themes/         Theme definitions (colors, fonts, sizes)
  render/pptxgenjs/  Slide masters, per-template slide renderers, block drawers
  utils/          Images, config, logger
  cli/            CLI entry point (Commander.js)
  compile.js      Top-level pipeline: markdown → AST → theme → render → .pptx
samples/          Sample Markdown files — feature-tour.md is a one-slide-
                  per-feature walkthrough of everything in this README;
                  showcase.md is a shorter directives-only demo
test/             node:test suite
```

---

## Testing

```bash
npm test
```

Runs on Node's built-in test runner (`node --test`). Covers the markdown
parser, directive extraction/parsing, semantic classification, the layout
engine's geometry and pagination, the LaTeX-to-Unicode fallback, theme
loading, diagram-plugin fallback paths, and end-to-end conversion —
including a test that exercises the real Mermaid rendering path (or its
placeholder fallback if `mmdc` isn't installed) and can take up to a
minute.

---

## License

MIT
