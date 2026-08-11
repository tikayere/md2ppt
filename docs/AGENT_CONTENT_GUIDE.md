# Agent guide: writing slidecraft-ready Markdown

Purpose-built checklist for an agent that has to turn a topic ("write a
course deck about X") into Markdown that `slidecraft` will compile cleanly,
without trial-and-error against the CLI. Source of truth is always
[`README.md`](../README.md) — this guide is a distilled, task-oriented
front door to it, not a replacement.

## 1. Decide the shape before writing prose

Sketch the deck as a list of slide *titles* first — each one will become
either a `# Heading` (title/section slide) or a `## Heading` (content
slide). Good course decks follow a predictable skeleton:

1. Title slide — first `# Heading` in the file, optionally with a
   subtitle line right after it.
2. `## Agenda` (or `Outline`/`Contents`) — a plain bullet list. No
   directive needed; slidecraft detects the title + list-only body and
   draws a clickable agenda automatically (each item jumps to the section
   slide with the matching title).
3. One `# Section Heading` per module — a lone `#` heading with **no body
   text** becomes a section-divider slide. Follow it with `##` content
   slides for that module's material.
4. A closing section (`## Summary`, `## Questions`, `## Next steps`).

Keep exactly one `#` for the deck title and one `#` per section divider;
everything else is `##`.

## 2. Split slides correctly

Slides break **only** on a lone `---` line or `<!-- slide -->` — headings
by themselves do *not* start a new slide. This is the single most common
mistake when generating a deck: writing a new `#`/`##` heading right
after closing a directive's `:::` with no `---` in between silently
merges it into the *previous* slide's content instead of creating a
section divider or new content slide. Concretely, this is wrong —
"Neural Networks" never becomes its own slide, it just gets appended as
a stray heading inside whatever slide came before it:

```markdown
:::chart bar title="…"
…
:::

# Neural Networks         ← WRONG: no --- before this heading
```

Always put a `---` immediately before **every** new `#`/`##` heading that
should start a slide (including section dividers between modules):

```markdown
:::chart bar title="…"
…
:::

---

# Neural Networks
```

**Never** put a bare `---` inside a directive body unless it's the
directive's own column/segment separator (`:::columns`, `:::grid`) —
those consume `---` internally as part of parsing the block, so it will
not accidentally end the slide early. After generating a full deck, grep
it for `^#` and confirm every match is preceded by a `---` line (or is
the very first line of the file).

## 3. Pick the right block for the content, not always a bullet list

Bullet lists are the default, but slidecraft has purpose-built directives
— using the closest match produces a much better-looking slide than
forcing everything into `- item` lines. Decision guide:

| Content shape | Use |
|---|---|
| Two related ideas side by side (before/after, code + explanation) | `:::columns` (add `weights="2,1"` if one side needs more room) |
| 3+ short parallel items (features, principles, pillars) | `:::grid cols=3` |
| Tabular numeric/comparison data | plain GFM table, or `:::table compact zebra=false` for dense data |
| A metric worth an actual chart | `:::chart bar/line/pie/doughnut/area title="…"` with a CSV body |
| A knowledge check | `:::quiz` (mark the right option with `*`) |
| A sequence of dated events / project history | `:::timeline` |
| Step-by-step narration of one code snippet | `:::walkthrough` |
| A short definition/gotcha/tip aside | `:::info` / `:::warning` / `:::success` / `:::danger` |
| A process/architecture diagram | fenced ` ```mermaid `/` ```dot `/` ```d2 `/` ```plantuml ` block |
| An equation | inline `$...$` or standalone `$$...$$` |
| Presenter-only context, answers, timing cues | `:::notes` |

Don't reach for `:::gallery`/`:::video`/local `![]()` images unless you
actually have real image/video files to point at (or a real, working
remote URL) — a broken path degrades ungracefully compared to the other
directives, which all have designed fallbacks. If no real assets exist,
prefer a `:::grid` or `:::columns` of text/diagram content instead of a
placeholder image.

## 4. Directive syntax, exactly

Every directive is:

```markdown
:::type optional attrs here
body
:::
```

The closing `:::` must be alone on its own line. Attributes are either
bare words (`compact`, `cols=3` shorthand keys) or `key="value"`/`key=value`
pairs on the opening line — never on their own line. Concrete forms to
copy:

```markdown
:::columns weights="2,1"
Left content…
---
Right content…
:::

:::grid cols=3
### Card one
Body…
---
### Card two
Body…
:::

:::table compact zebra=false
| Metric | Value |
|---|---:|
| Speed | 42 |
:::

:::chart bar title="Revenue vs Cost ($M)"
,Revenue,Cost
Q1,3.2,1.1
Q2,4.1,1.4
:::

:::quiz
Which planet is closest to the sun?
* Mercury
- Venus
- Earth
:::

:::timeline
2022 Started the project
2023 Reached 100 customers
:::

:::info
A short aside.
:::

:::notes
Presenter-only context.
:::
```

Chart body is a CSV: header row is `,series1,series2,…` (leading comma
before the first series name), each following row is `category,val,val`.
Quiz options: exactly one line starts with `*` (the correct answer),
every other option starts with `-`.

## 5. Math and code

- Inline math: `$T$` renders inline in the sentence. Standalone `$$ … $$`
  on its own line(s) renders as a centered vector image — use this for
  any equation worth emphasizing rather than burying it inline.
- Fenced code blocks (` ```python `, ` ```js `, etc.) get real syntax
  highlighting; a plain fenced block with a real language tag always
  looks better than pasting code into a bullet list.
- For teaching through code specifically, prefer `:::walkthrough` over a
  static block — it turns one snippet into a step-by-step build-up:

  ````markdown
  :::walkthrough python
  ```python
  def relu(x):
      return max(0, x)
  ```
  @1-1 Define the function
  @2 Clamp negative inputs to zero
  :::
  ````

## 6. Validate before treating content as final

An agent generating content for this tool should always close the loop
with a real compile, not just "the Markdown looks right":

```bash
node bin/slidecraft.js path/to/deck.md -o path/to/deck.pptx --toc --verbose
```

- `--verbose` surfaces the real error instead of a swallowed exception if
  a diagram/math/plugin step fails.
- A nonzero exit or an unexpected slide count is a signal to re-read the
  specific directive's syntax above, not to fall back to plain bullets.
- If LibreOffice is available, `--preview` (or a standalone `slidecraft
  preview deck.pptx`) renders PNGs per slide — the only way to actually
  *see* whether spacing/columns/chart layout came out as intended, since
  the compiler succeeding only proves the Markdown parsed, not that it
  looks good.
- Sanity-check the slide count matches the number of `#`/`##` headings (+
  agenda + any auto "(cont.)" overflow slides) — a count far off from
  expected usually means a stray `---` split a slide early or a directive
  wasn't closed.

## 7. Theming

Pick a built-in theme by audience/tone (`minimal`, `professional`,
`dark`, `academic`, `modern`) rather than leaving it at the default
un-thought-about — `--theme academic` for course material,
`--theme professional`/`dark` for corporate. Only reach for
`--theme-file` + `slidecraft theme init` when an actual brand color/font
is specified; otherwise a built-in theme is more reliable than a
hand-written override.
