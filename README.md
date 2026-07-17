# md2ppt

Convert Markdown documents into professional PowerPoint presentations (.pptx) — from the command line.

```bash
md2ppt talk.md
```

---

## Features

- **5 built-in themes** — Minimal, Professional, Dark, Academic, Modern Gradient
- **Mermaid diagrams** — flowchart, sequence, class, state, ER, pie, git, gantt, mindmap, and more (requires `@mermaid-js/mermaid-cli`). Diagrams automatically pick up the active theme's font, accent color, and background so they blend into the slide instead of looking like a pasted-in white box.
- **LaTeX math** — inline `$...$` and display `$$...$$`. Display/standalone formulas render as crisp vector-quality images via MathJax (no browser required); inline formulas render as their nearest Unicode reading (`\alpha_i^2` → `αᵢ²`).
- **Syntax highlighting** — JS, TS, Python, Go, Rust, Java, C#, SQL, Bash, YAML, JSON, …
- **Tables** — GFM tables with styled headers, alternating rows, content-proportional column widths, and automatic "(cont.)" pagination for tables too long for one slide
- **Callout blocks** — `:::info`, `:::warning`, `:::success`, `:::danger`
- **Blockquotes** — rendered with a left border
- **Task lists** — `- [x]` / `- [ ]`
- **Images** — local or remote; PNG, JPEG, SVG, WebP, GIF (first frame)
- **Overflow pagination** — a slide with more content than fits automatically continues onto an auto-generated "(cont.)" slide instead of silently truncating
- **Footer & logo** — `--footer`/`--logo` (or config file) stamp every content slide
- **Real slide numbers** — a native, auto-updating PowerPoint page-number field, not a static label
- **Speaker notes** — `:::notes` blocks become PowerPoint presenter notes
- **Agenda / TOC slide** — `--toc` flag
- **Watch mode** — `--watch` for live reload
- **Config file** — `md2ppt.config.json`

---

## Installation

```bash
npm install -g .
```

Or run directly:

```bash
node src/cli/index.js input.md
```

### Optional: Mermaid diagram rendering

```bash
npm install -g @mermaid-js/mermaid-cli
```

Without this, diagram slides show a styled placeholder with the diagram
type. If `mmdc` is installed but rendering still fails (common in Docker/CI,
where the default user is root and Chrome's sandbox can't start), md2ppt
automatically launches Chrome with `--no-sandbox` and prints the real reason
to the console (run with `--verbose` for full detail) instead of silently
falling back to the placeholder.

---

## CLI Usage

```bash
# Basic conversion
md2ppt presentation.md

# Specify output file
md2ppt presentation.md -o slides.pptx

# Choose a theme
md2ppt presentation.md --theme dark

# Fully custom theme (colors/fonts), layered over a built-in base
md2ppt presentation.md --theme-file brand.json

# List available themes
md2ppt --list-themes

# 16:9 layout (default)
md2ppt presentation.md --layout wide

# 4:3 layout
md2ppt presentation.md --layout standard

# Generate a table-of-contents / agenda slide
md2ppt presentation.md --toc

# Custom accent color
md2ppt presentation.md --accent-color "#0D9488"

# Watch mode (auto-regenerate on save)
md2ppt presentation.md --watch

# Verbose output
md2ppt presentation.md --verbose

# Show help
md2ppt --help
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

For brand colors/fonts more precise than `--accent-color`/`--font-*` allow,
point `--theme-file` at a JSON file. Only specify what you want to change —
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

Slides split automatically on:

```markdown
---
```

or

```markdown
<!-- slide -->
```

The **first `# Heading`** becomes the title slide. Subsequent lone `# Headings` with no body text become section dividers.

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

:::success
Everything worked!
:::

:::danger
Critical alert.
:::
```

### Mermaid diagrams

````markdown
```mermaid
flowchart LR
  A --> B --> C
```
````

### LaTeX math

```markdown
Inline: the constant $T$ controls diversity.

Standalone (rendered as its own centered equation, same as $$...$$):
$E = mc^2$

Display:
$$
\int_0^\infty e^{-x^2} dx = \frac{\sqrt{\pi}}{2}
$$
```

Formulas are rendered to real vector-quality PNG images via MathJax — no
external LaTeX install, no headless browser required. A formula that is the
*entire* content of a line (like the "Standalone" example above) is rendered
as its own centered equation image, the same as `$$...$$`. A formula
*embedded inside a sentence* (like the "Inline" example) can't become a
rendered image — PowerPoint text runs can't embed an image mid-line — so
it's converted to its nearest plain-Unicode reading instead (Greek letters,
`\frac`/`\sqrt`, super/subscripts, common operators), e.g. `\alpha_i^2`
becomes `αᵢ²` rather than leaking the raw LaTeX source. Put a formula on its
own line if you want the fully rendered, vector-quality version.

### Tables

```markdown
| Column A | Column B | Column C |
|:---------|:--------:|---------:|
| Value 1  | Value 2  | Value 3  |
```

Column alignment follows standard GFM syntax (`:---` left, `:---:` center,
`---:` right) and is honored in the rendered table — including the header
row. A literal pipe inside a cell can be escaped as `\|`.

### Links and autolinks

```markdown
[a link](https://example.com)
<https://example.com>
```

### Escaping markdown characters

A backslash escapes the character after it so it's shown literally instead
of being read as markup: `\*not italic\*` renders as *not italic* (with
literal asterisks), same for `` \_ \` \[ \] \\ `` and other punctuation.

### Images

```markdown
![Alt text](./images/photo.png)
![Remote](https://example.com/image.jpg)
```

---

## Configuration File

Create `md2ppt.config.json` in your project root:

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
  "title": "My Presentation"
}
```

---

## Testing

```bash
npm test
```

Runs on Node's built-in test runner (`node --test`, no extra dependencies
beyond `jszip`, used to inspect generated `.pptx` output in the integration
tests). Covers the markdown parser, the LaTeX-to-Unicode fallback, theme
loading, and end-to-end conversion — including one test that exercises the
real Mermaid rendering path (or its placeholder fallback if `mmdc` isn't
installed) and can take up to a minute.

---

## Project Structure

```
src/
  cli/          CLI entry point (Commander.js)
  parser/       Markdown → slide objects
  ppt/          Slide objects → pptxgenjs
  themes/       Theme definitions (colors, fonts, sizes)
  diagrams/     Mermaid rendering
  latex/        MathJax → PNG (math formulas)
  syntax/       highlight.js code highlighting
  utils/        Images, config, logger
samples/        Sample Markdown files
test/           node:test suite (parser, latex, themes, end-to-end)
```

---

## License

MIT
