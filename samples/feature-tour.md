# Slidecraft Feature Tour
## Every feature, one slide at a time

---

# Agenda

- Text formatting & lists
- Tables & quotes
- Callouts & code
- Math
- Images & media
- Directives for structure
- Diagrams
- Overflow & pagination

:::notes
This is a speaker note — it never appears on the slide itself, only in
PowerPoint's Presenter View. Use ":::notes" blocks for talking points,
reminders, or timing cues.
:::

---

# Text & Lists

---

# Text Formatting

This paragraph shows **bold**, *italic*, ***bold italic***, ~~strikethrough~~,
and `inline code`. It also has a [regular link](https://example.com) and an
autolink: <https://example.com>.

Escaping still works: \*not italic\* and \_not italic either\_ render as
literal punctuation instead of markup.

---

# Lists

- First-level item with **bold** text
- Second item with `inline code`
  - A nested sub-point
  - Another nested sub-point
- Third item
1. Ordered items work too
2. ...and keep their numbering
3. ...across the whole list

- [x] Task lists — completed item
- [ ] Task lists — open item

---

# Tables

| Feature       | Directive     | Native PPTX object |
|:--------------|:-------------:|--------------------:|
| Chart         | `:::chart`    | Yes (editable)       |
| Diagram       | fenced code   | Image (PNG)           |
| Quiz          | `:::quiz`     | Shapes + text          |

GFM column alignment (`:---`, `:---:`, `---:`) is honored, including in the
header row.

---

# Leonardo da Vinci

> Simplicity is the ultimate sophistication.

---

# Callouts & Code

---

# Callout Blocks

:::info
Informational message — use for context or background.
:::

:::warning
Something to watch out for.
:::

:::success
Everything worked as expected.
:::

:::danger
A critical alert the audience shouldn't miss.
:::

---

# Syntax-Highlighted Code

```python
def fibonacci(n):
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a
```

---

# Math

Inline math reads naturally in a sentence: the softmax temperature $T$
controls how sharply logits $z_w$ are converted to probabilities, and
$\alpha_i^2$ renders as its nearest Unicode form.

Display math renders as its own crisp, centered equation image:

$$
P(w_t \mid w_{<t}) = \frac{\exp(z_{w_t} / T)}{\sum_{w} \exp(z_w / T)}
$$

---

# Images & Media

---

# Full-Bleed Image

![A scenic mountain lake](https://picsum.photos/id/1018/1600/900)

---

# Image Beside Content

![A forest path](https://picsum.photos/id/1015/900/1200)

A single image alongside other content (this paragraph, or a list/table)
automatically gets the "image-left" layout instead of full-bleed — the
layout engine picks this based on what's on the slide, not a manual flag.

- Works with bullet lists too
- Or tables, code, anything else

---

# Image Gallery

:::gallery cols=2
![Mountains](https://picsum.photos/id/1015/600/400)
![Forest](https://picsum.photos/id/1019/600/400)
![Coast](https://picsum.photos/id/1016/600/400)
![City](https://picsum.photos/id/1020/600/400)
:::

---

# Embedded Video

:::video
https://www.youtube.com/watch?v=dQw4w9WgXcQ
:::

---

# Directives for Structure

---

# Columns

:::columns
## Before slidecraft

- Manual slide layout
- Copy-pasted templates
- Hours per deck

---

## After slidecraft

- Markdown → deck in minutes
- Reusable themes
- Directives for real structure
:::

---

# Card Grid

:::grid cols=3
### Fast

Minutes, not hours.

---

### Themed

Consistent branding across every deck.

---

### Flexible

Directives express real structure, not just bullet points.
:::

---

# Native Chart

:::chart bar title="Revenue vs Cost ($M)"
,Revenue,Cost
Q1,3.2,1.1
Q2,4.1,1.4
Q3,5.0,1.8
Q4,6.2,2.0
:::

This is a real, editable PowerPoint chart (`addChart`) — not a screenshot.

---

# Pop Quiz

:::quiz
Which planet is closest to the sun?
* Mercury
- Venus
- Earth
- Mars
:::

---

# Code Walkthrough

:::walkthrough js
```js
function average(numbers) {
  const total = numbers.reduce((sum, n) => sum + n, 0);
  return total / numbers.length;
}
```
@1-1 Declare the function and its parameter
@2 Sum every number with reduce()
@3 Divide the sum by how many numbers there are
:::

---

# Timeline (Directive)

:::timeline
2022 Started the project
2023 Reached 100 customers
2024 Series A funding
2025 International launch
:::

---

# Timeline

- 2022 Founded as a side project
- 2023 First paying customers
- 2024 Series A funding
- 2025 International launch
- 2026 1,000th customer

---

# Diagrams

---

# Mermaid Flowchart

```mermaid
flowchart LR
  A[Markdown] --> B[Presentation AST]
  B --> C[Layout Engine]
  C --> D[PptxGenJS Renderer]
  D --> E[.pptx]
```

---

# PlantUML Sequence Diagram

```plantuml
@startuml
Author -> Slidecraft: Markdown + directives
Slidecraft -> LayoutEngine: Plan geometry
LayoutEngine -> Renderer: Draw slide
Renderer -> Author: .pptx
@enduml
```

---

# Graphviz Graph

```dot
digraph Pipeline {
  Markdown -> AST
  AST -> Layout
  Layout -> Renderer
  Renderer -> PPTX
}
```

---

# D2 Diagram

```d2
Markdown -> AST: parse
AST -> Layout: plan
Layout -> Renderer: draw
Renderer -> PPTX: write
```

---

# Overflow & Pagination

---

# Long List

- Item 1 with enough descriptive filler text to force line wrapping
- Item 2 with enough descriptive filler text to force line wrapping
- Item 3 with enough descriptive filler text to force line wrapping
- Item 4 with enough descriptive filler text to force line wrapping
- Item 5 with enough descriptive filler text to force line wrapping
- Item 6 with enough descriptive filler text to force line wrapping
- Item 7 with enough descriptive filler text to force line wrapping
- Item 8 with enough descriptive filler text to force line wrapping
- Item 9 with enough descriptive filler text to force line wrapping
- Item 10 with enough descriptive filler text to force line wrapping
- Item 11 with enough descriptive filler text to force line wrapping
- Item 12 with enough descriptive filler text to force line wrapping
- Item 13 with enough descriptive filler text to force line wrapping
- Item 14 with enough descriptive filler text to force line wrapping
- Item 15 with enough descriptive filler text to force line wrapping
- Item 16 with enough descriptive filler text to force line wrapping
- Item 17 with enough descriptive filler text to force line wrapping
- Item 18 with enough descriptive filler text to force line wrapping
- Item 19 with enough descriptive filler text to force line wrapping
- Item 20 with enough descriptive filler text to force line wrapping

This list is too long for one slide — watch it continue automatically onto
an auto-generated "(cont.)" slide instead of being cut off.

---

# Thank You
