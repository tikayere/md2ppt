// Generic ":::type [attrs]\n<body>\n:::" directive extraction, used by the
// parser to recognize columns/grid/chart/quiz/gallery/walkthrough/timeline/
// video/callout/notes blocks alongside plain markdown.
//
// Directives are pulled out of the source in one line-scanning pass (before
// slide-splitting) and replaced with a single-line opaque placeholder —
// the same technique already used for inline/display math placeholders in
// src/parser/index.js. This matters because a directive's OWN body may
// contain a lone "---" (columns/grid use it as an internal separator, see
// splitSegments below) which must never be mistaken for a slide separator
// or a block boundary while the directive is still raw text.
//
// Only the directive types that don't need nested markdown parsing (chart/
// quiz/gallery/walkthrough/timeline/video) are fully parsed here; columns/
// grid just get their body split into segments — the parser resolves those
// segments into blocks itself (it owns parseContent, avoiding a circular
// import back into this module).

const PLACEHOLDER_MARK = "";
const DIRECTIVE_PLACEHOLDER_RE = new RegExp(
  `^${PLACEHOLDER_MARK}DIRECTIVE(\\d+)${PLACEHOLDER_MARK}$`,
);

export function isDirectivePlaceholder(line) {
  return DIRECTIVE_PLACEHOLDER_RE.exec(line.trim());
}

/**
 * Scans `text` for ":::type ...attrs\n<body>\n:::" regions (fence-aware: a
 * "```"-fenced code block is tracked so a literal "::: " inside example code
 * isn't mistaken for a directive open), replacing each with a placeholder
 * line and returning `{ text, directives }` where `directives` maps the
 * placeholder's numeric id to `{ type, attrs, body }`.
 */
export function extractDirectives(text) {
  const lines = text.split("\n");
  const out = [];
  const directives = new Map();
  let inCodeFence = false;
  let id = 0;
  let dirType = null;
  let dirAttrs = null;
  let dirBodyLines = null;

  for (const line of lines) {
    if (dirType !== null) {
      if (line.trim() === ":::") {
        directives.set(id, { type: dirType, attrs: dirAttrs, body: dirBodyLines.join("\n") });
        out.push(`${PLACEHOLDER_MARK}DIRECTIVE${id}${PLACEHOLDER_MARK}`);
        id++;
        dirType = null;
        dirAttrs = null;
        dirBodyLines = null;
      } else {
        dirBodyLines.push(line);
      }
      continue;
    }

    if (/^\s*```/.test(line)) inCodeFence = !inCodeFence;

    if (!inCodeFence) {
      const m = line.match(/^:::([a-zA-Z][\w-]*)(.*)$/);
      if (m) {
        dirType = m[1].toLowerCase();
        dirAttrs = parseAttrs(m[2]);
        dirBodyLines = [];
        continue;
      }
    }

    out.push(line);
  }

  // Unterminated directive (missing closing ":::") — flush its raw lines
  // back rather than silently swallowing the rest of the document.
  if (dirType !== null) {
    out.push(`:::${dirType}`, ...dirBodyLines);
  }

  return { text: out.join("\n"), directives };
}

// Parses the attribute string trailing a directive's opening line, e.g.
// `:::chart bar title="Q3 Revenue"` → attrs = { _: ['bar'], title: 'Q3 Revenue' }.
// Bare tokens (no "=") collect into `_` (positional args); `key=value` and
// `key="quoted value"` become named attributes.
function parseAttrs(str) {
  const attrs = { _: [] };
  const re = /([a-zA-Z][\w-]*)=("([^"]*)"|'([^']*)'|(\S+))|(\S+)/g;
  let m;
  while ((m = re.exec(str)) !== null) {
    if (m[1]) {
      attrs[m[1]] = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5];
    } else if (m[6]) {
      attrs._.push(m[6]);
    }
  }
  return attrs;
}

// Splits a directive body on lines that are exactly "---" (3+ dashes) into
// segments — used by columns (each segment = one column) and grid (each
// segment = one item). Kept here (rather than in the parser) since it's a
// pure string operation shared by both.
export function splitSegments(body) {
  const lines = body.split("\n");
  const segments = [];
  let current = [];
  for (const line of lines) {
    if (/^-{3,}$/.test(line.trim())) {
      segments.push(current.join("\n"));
      current = [];
    } else {
      current.push(line);
    }
  }
  segments.push(current.join("\n"));
  return segments.map((s) => s.trim()).filter(Boolean);
}

// ── Per-type body parsers (pure — no nested markdown parsing) ──────────────

// CSV-ish table → { chartType, title, series }. First row's cells (after
// the blank/label first cell) name each series; each following row is one
// category with one numeric value per series — the shape pptxgenjs's
// addChart() wants directly (an array of {name, labels, values}).
export function parseChartBody(attrs, body) {
  const rows = body
    .trim()
    .split("\n")
    .map((r) => r.split(",").map((c) => c.trim()))
    .filter((r) => r.some(Boolean));

  const chartType = (attrs._[0] || "bar").toLowerCase();
  if (rows.length < 2) return { chartType, title: attrs.title || null, series: [] };

  const seriesNames = rows[0].slice(1);
  const categories = rows.slice(1).map((r) => r[0]);
  const series = seriesNames.map((name, i) => ({
    name,
    labels: categories,
    values: rows.slice(1).map((r) => Number(r[i + 1]) || 0),
  }));

  return { chartType, title: attrs.title || null, series };
}

// Question + options; a "* " prefix marks the correct option, "- " a
// regular one — everything before the first option line is the question.
export function parseQuizBody(attrs, body) {
  const lines = body.split("\n");
  const optIdx = lines.findIndex((l) => /^[*\-]\s+/.test(l.trim()));
  const questionLines = optIdx === -1 ? lines : lines.slice(0, optIdx);
  const optionLines = optIdx === -1 ? [] : lines.slice(optIdx);

  const question = questionLines.join(" ").replace(/\s+/g, " ").trim();
  const options = optionLines
    .map((l) => l.trim())
    .filter((l) => /^[*\-]\s+/.test(l))
    .map((l) => ({ correct: l.startsWith("*"), text: l.replace(/^[*\-]\s+/, "") }));

  return { question, options };
}

// One or more "![alt](src)" images → a gallery. `cols` attr controls the
// grid column count (falls back to an automatic square-ish grid downstream).
export function parseGalleryBody(attrs, body) {
  const images = [];
  const re = /!\[([^\]]*)\]\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(body)) !== null) images.push({ alt: m[1], src: m[2] });
  return { cols: attrs.cols ? Number(attrs.cols) : null, images };
}

// A single fenced code block plus "@N caption" / "@N-M caption" step
// markers (one line-range highlight per output slide). No step markers at
// all just highlights the whole snippet as a single "step".
export function parseWalkthroughBody(attrs, body) {
  const fenceMatch = body.match(/```(\w*)\n([\s\S]*?)```/);
  const lang = (fenceMatch && fenceMatch[1]) || attrs._[0] || "text";
  const code = fenceMatch ? fenceMatch[2].replace(/\n$/, "") : "";
  const rest = fenceMatch ? body.slice(fenceMatch.index + fenceMatch[0].length) : body;

  const steps = [];
  const stepRe = /^@(\d+)(?:-(\d+))?\s+(.*)$/gm;
  let m;
  while ((m = stepRe.exec(rest)) !== null) {
    steps.push({ from: Number(m[1]), to: m[2] ? Number(m[2]) : Number(m[1]), caption: m[3].trim() });
  }
  if (steps.length === 0) {
    steps.push({ from: 1, to: Math.max(1, code.split("\n").length), caption: "" });
  }

  return { lang, code, steps };
}

// "<marker> <text>" per line, e.g. "2024 Series A funding" — marker is
// usually a year but can be any short label.
export function parseTimelineBody(attrs, body) {
  const items = body
    .trim()
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(\S+)\s+(.*)$/);
      return m ? { marker: m[1], text: m[2] } : { marker: "", text: line };
    });
  return { items };
}

// A bare local path or URL; a youtube.com/youtu.be URL is flagged so the
// renderer can embed it as an online video rather than a local media file.
export function parseVideoBody(attrs, body) {
  const src = body.trim().split("\n")[0]?.trim() || "";
  const youtube = /(^https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)/i.test(src);
  return { src, youtube };
}
