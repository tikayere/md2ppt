// Markdown parser: converts raw markdown into a Presentation AST
// (see src/ast/index.js) — an array of Slide{blocks[]} objects, each block
// a typed union (heading/paragraph/list/table/image/code/quote/callout/
// math/mermaid/columns/grid/chart/quiz/gallery/walkthrough/timeline/video).

import { texToUnicode } from "../latex/index.js";
import { createSlide, resetSlideIds } from "../ast/index.js";
import { classifySlide } from "../semantic/index.js";
import { diagramFenceLangs } from "../plugins/index.js";
import {
  extractDirectives,
  isDirectivePlaceholder,
  splitSegments,
  parseChartBody,
  parseQuizBody,
  parseGalleryBody,
  parseWalkthroughBody,
  parseTimelineBody,
  parseVideoBody,
} from "../directives/index.js";

// Inline math: $...$
function renderInlineMath(text) {
  return text.replace(
    /\$([^$\n]+?)\$/g,
    (_, expr) => `[MATH:${encodeMathExpr(expr)}:MATH]`,
  );
}

// Display math: $$...$$
function renderDisplayMath(text) {
  return text.replace(
    /\$\$([^$]+?)\$\$/gs,
    (_, expr) => `[DISPLAYMATH:${encodeMathExpr(expr.trim())}:DISPLAYMATH]`,
  );
}

function encodeMathExpr(expr) {
  return Buffer.from(expr, "utf8").toString("base64");
}

function decodeMathExpr(b64) {
  try {
    return Buffer.from(b64, "base64").toString("utf8");
  } catch {
    return "";
  }
}

// Reached only for math that survives *embedded inside other text* (a whole
// block that's just one formula is promoted to a rendered image element
// instead, see parseContent below). PPTX text runs can't embed an image
// mid-line, so these are converted to their nearest Unicode approximation
// (Greek letters, super/subscripts, operators) instead of leaking raw LaTeX
// source (e.g. "\alpha_i^2") into the sentence.
function resolveInlineMathPlaceholders(text) {
  return text
    .replace(/\[DISPLAYMATH:(.+?):DISPLAYMATH\]/g, (_, b64) =>
      texToUnicode(decodeMathExpr(b64)),
    )
    .replace(/\[MATH:(.+?):MATH\]/g, (_, b64) =>
      texToUnicode(decodeMathExpr(b64)),
    );
}

function decodeEntities(str) {
  return str
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

// Strips our small inline-HTML vocabulary down to plain text for the
// `.text` convenience field every element carries (used for plain-text
// contexts like slide titles, table-cell width estimates, or code that
// just needs the words without formatting). Also decodes entities — a
// stray "<"/">"/"&" gets escaped to an entity earlier (see
// escapeStrayAngles) specifically so it survives the pipeline instead of
// vanishing, and needs to come back out as a literal character here rather
// than showing up as literal "&lt;" text.
function stripHtml(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, "")).trim();
}

/**
 * Converts strings with basic HTML formatting tags into PPTX-friendly text runs.
 * Use this in your slide renderer to map styles elegantly without raw tags.
 */
export function parseInlineToTextRuns(htmlText) {
  const tokenRegex =
    /(<b><i>[\s\S]*?<\/i><\/b>|<b>[\s\S]*?<\/b>|<i>[\s\S]*?<\/i>|<code>[\s\S]*?<\/code>|<s>[\s\S]*?<\/s>|<a href="[^"]+">[\s\S]*?<\/a>|[^<]+)/g;
  const matches = htmlText.match(tokenRegex) || [htmlText];

  return matches.map((token) => {
    if (token.startsWith("<b><i>")) {
      return {
        text: token.replace(/<\/?b><\/?i>/g, ""),
        options: { bold: true, italic: true },
      };
    } else if (token.startsWith("<b>")) {
      return { text: token.replace(/<\/?b>/g, ""), options: { bold: true } };
    } else if (token.startsWith("<i>")) {
      return { text: token.replace(/<\/?i>/g, ""), options: { italic: true } };
    } else if (token.startsWith("<code>")) {
      return {
        text: token.replace(/<\/?code>/g, ""),
        options: { fontFace: "Courier New" },
      };
    } else if (token.startsWith("<s>")) {
      return { text: token.replace(/<\/?s>/g, ""), options: { strike: true } };
    } else if (token.startsWith("<a ")) {
      const href = token.match(/href="([^"]+)"/)?.[1] || "";
      const text = token.replace(/<a[^>]*>|<\/a>/g, "");
      return {
        text,
        options: { hyperlink: { url: href }, underline: true, color: "0000FF" },
      };
    }
    return { text: token };
  });
}

// GFM lets a cell contain a literal pipe via "\|"; that has to be protected
// *before* splitting the row on "|" (otherwise it's indistinguishable from a
// real column separator), then restored to a literal "|" in the cell text —
// renderInline()'s own escape handling only ever sees text after this split
// has already happened, so it can't do this part.
function protectPipes(line) {
  return line.replace(/\\\|/g, `${PLACEHOLDER_MARK}PIPE${PLACEHOLDER_MARK}`);
}
function restorePipes(text) {
  return text.replace(new RegExp(`${PLACEHOLDER_MARK}PIPE${PLACEHOLDER_MARK}`, "g"), "|");
}

// A GFM header-separator row (`|---|:---:|---:|`) may mark each column's
// alignment with leading/trailing colons.
function parseColumnAlignments(separatorLine) {
  return separatorLine
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => {
      const t = cell.trim();
      const left = t.startsWith(":");
      const right = t.endsWith(":");
      if (left && right) return "center";
      if (right) return "right";
      if (left) return "left";
      return null;
    });
}

// Parse GFM table markdown into row data
function parseTable(src) {
  const lines = src.trim().split("\n");
  if (lines.length < 2) return null;

  const parseRow = (line) =>
    protectPipes(line)
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => {
        const formatted = renderInline(restorePipes(c.trim()));
        return {
          html: formatted,
          text: stripHtml(formatted),
          runs: parseInlineToTextRuns(formatted), // PPTX safe formatting chunks
        };
      });

  const headers = parseRow(lines[0]);
  const aligns = parseColumnAlignments(lines[1] || "");
  const rows = lines
    .slice(2)
    .filter((l) => l.trim() && !/^\|?\s*[:\-|\s]+\s*\|?$/.test(l))
    .map(parseRow);
  return { headers, rows, aligns };
}

export function parseMarkdown(source, options = {}) {
  resetSlideIds();
  let text = source.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  text = renderDisplayMath(text);
  text = renderInlineMath(text);

  const { text: withPlaceholders, directives } = extractDirectives(text);

  const chunks = splitIntoSlides(withPlaceholders, options);
  return chunks.map((chunk, idx) => {
    const slide = parseSlide(chunk, idx, directives);
    const semantic = classifySlide(slide);
    if (semantic) {
      slide.semanticType = semantic.semanticType;
      slide.semanticData = semantic.semanticData;
    }
    return slide;
  });
}

// Splits the document into slide chunks on explicit separators only:
// a line that is just "---" (a horizontal rule, optionally surrounded by
// blank lines) or an `<!-- slide -->` comment, exactly as documented in the
// README. Fence-aware, so a "---" that happens to appear inside a ```code```
// block is never mistaken for a slide break. Directive bodies (columns/grid)
// that use "---" as an internal separator are never a concern here either —
// extractDirectives() above already replaced them with a single placeholder
// line before this function ever sees the text.
//
// IMPORTANT: this must NOT split on every blank line ("\n\n") — a plain
// paragraph break within a slide (e.g. an intro paragraph followed by a
// bullet list) is not a new slide. An earlier version of this function did
// split on "\n\n" as well, which shredded any markdown with normal paragraph
// spacing into one slide per paragraph.
function splitIntoSlides(text, options) {
  const lines = text.split("\n");
  const parts = [];
  let current = [];
  let inFence = false;

  const isSeparator = (line) => {
    const t = line.trim();
    return /^-{3,}$/.test(t) || /^<!--\s*slide\s*-->$/i.test(t);
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;

    if (!inFence && isSeparator(line)) {
      parts.push(current.join("\n"));
      current = [];
      continue;
    }
    current.push(line);
  }
  parts.push(current.join("\n"));

  const slideChunks = parts.map((p) => p.trim()).filter(Boolean);

  if (options.splitOnH1 !== false) {
    const result = [];
    for (const part of slideChunks) {
      result.push(...splitOnH1(part));
    }
    return result.filter((p) => p.trim());
  }

  return slideChunks;
}

function splitOnH1(text) {
  const lines = text.split("\n");
  const chunks = [];
  let current = [];
  let foundFirst = false;

  for (const line of lines) {
    if (/^# /.test(line) && foundFirst) {
      if (current.length) chunks.push(current.join("\n"));
      current = [line];
    } else {
      if (/^# /.test(line)) foundFirst = true;
      current.push(line);
    }
  }
  if (current.length) chunks.push(current.join("\n"));
  return chunks;
}

// Directive placeholders whose type is "notes"/"note" don't become a block —
// they're pulled out into slide.notes instead, same behavior as the old
// dedicated ":::notes" handling, just resolved through the same generic
// directive mechanism as every other directive now.
function extractNotes(text, directives) {
  const lines = text.split("\n");
  let notes = null;
  const kept = [];
  for (const line of lines) {
    const m = isDirectivePlaceholder(line);
    if (m) {
      const d = directives.get(Number(m[1]));
      if (d && /^notes?$/.test(d.type)) {
        notes = d.body.trim();
        continue;
      }
    }
    kept.push(line);
  }
  return { notes, text: kept.join("\n") };
}

function parseSlide(rawText, index, directives) {
  const { notes, text } = extractNotes(rawText, directives);

  const slide = createSlide({ index, raw: text, notes });

  const lines = text.trim().split("\n");

  if (index === 0 && /^# /.test(lines[0])) {
    slide.type = "title";
    slide.title = stripHtml(renderInline(lines[0].replace(/^# /, "").trim()));
    const subtitleLine = lines.find((l) => /^## /.test(l));
    if (subtitleLine)
      slide.subtitle = renderInline(subtitleLine.replace(/^## /, "").trim());
    const rest = lines
      .slice(1)
      .filter((l) => !/^## /.test(l) || l !== subtitleLine)
      .join("\n")
      .trim();
    if (rest) slide.blocks = parseContent(rest, directives);
    return slide;
  }

  // A short line directly under a lone "# Heading" (three raw lines total:
  // heading, blank, one more line) is read as a section divider's subtitle
  // — but only when that line actually reads like plain subtitle text. A
  // directive placeholder collapses arbitrary (possibly large) content down
  // to one line, so it must never qualify; same for an image, blockquote,
  // table row, list item, sub-heading, or code fence — each of those is
  // real body content a real course-content author writes directly under a
  // heading all the time (e.g. "# Diagram\n\n![x](x.png)"), not a subtitle.
  // Without this, that whole block silently turns into decorative
  // "section + subtitle" chrome and its actual content vanishes.
  const rest = lines.slice(1).join("\n").trim();
  const restLooksLikeStructuredContent =
    lines.slice(1).some((l) => isDirectivePlaceholder(l)) ||
    /^!\[/.test(rest) ||
    /^>/.test(rest) ||
    /^```/.test(rest) ||
    /^\|/.test(rest) ||
    /^[-*+]\s/.test(rest) ||
    /^\d+\.\s/.test(rest) ||
    /^#{2,4}\s/.test(rest);

  if (/^# /.test(lines[0]) && lines.length <= 3 && !restLooksLikeStructuredContent) {
    slide.type = "section";
    slide.title = stripHtml(renderInline(lines[0].replace(/^# /, "").trim()));
    if (rest) slide.subtitle = renderInline(rest);
    return slide;
  }

  if (/^#{1,3} /.test(lines[0])) {
    slide.title = stripHtml(
      renderInline(lines[0].replace(/^#{1,3} /, "").trim()),
    );
    const contentText = lines.slice(1).join("\n").trim();
    if (contentText) slide.blocks = parseContent(contentText, directives);
  } else {
    slide.blocks = parseContent(text.trim(), directives);
  }

  return slide;
}

// A top-level (non-indented) task-list line, e.g. "- [x] done". Checked
// first since it also matches the plain-bullet pattern below.
const isTaskLine = (line) => /^- \[[ x]\]/.test(line);
// A top-level (non-indented) bullet or ordered-list marker line. Indented
// continuation/sub-items never match this (no leading-space allowance) —
// they fall through to the default "just keep accumulating" branch in
// splitBlocks below regardless of this boundary logic.
const isPlainListLine = (line) => !isTaskLine(line) && (/^[\-\*\+] /.test(line) || /^\d+\. /.test(line));

function splitBlocks(text) {
  const lines = text.split("\n");
  const blocks = [];
  let current = [];
  let inFence = false;

  const isBlockBoundary = (line) => {
    if (isDirectivePlaceholder(line)) return true;
    // A heading is always a single-line leaf block — once `current` is
    // just a heading, the very next non-blank line must start a new block
    // regardless of what it looks like (a paragraph or image with no blank
    // line separating it from the heading above is a very natural pattern
    // in hand-written content, e.g. inside a ":::columns"/":::grid" item).
    // Without this, that next line silently merges into the heading's own
    // block and the heading regex below only ever captures its first line,
    // dropping everything after it.
    if (current.length === 1 && /^#{2,4} /.test(current[0])) return true;
    if (/^---$/.test(line.trim())) return false; // Ignore slide/horizontal splitters
    if (/^\|?\s*[:\-|\s]+\s*\|?$/.test(line.trim())) return false; // Ignore table syntax rows

    // Consecutive list-item lines (same family: task vs. plain
    // bullet/ordered) must stay grouped into ONE block — otherwise each
    // item becomes its own single-item `list` element downstream, which
    // silently resets ordered-list numbering back to "1." on every item.
    // A list-item line is still a boundary against anything that ISN'T
    // already a matching in-progress list (e.g. the first item of a new
    // list right after a paragraph).
    if (isTaskLine(line)) return !(current.length && current.every(isTaskLine));
    if (isPlainListLine(line)) return !(current.length && current.every(isPlainListLine));

    return (
      /^#{2,4} /.test(line) ||
      /^>/.test(line) ||
      (/^\|/.test(line) && !current.join("\n").includes("|")) // Start table block cleanly
    );
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      current.push(line);
      continue;
    }

    if (inFence) {
      current.push(line);
    } else if (isDirectivePlaceholder(line)) {
      if (current.length) {
        blocks.push(current.join("\n"));
        current = [];
      }
      blocks.push(line);
    } else if (line.trim() === "") {
      if (current.length) {
        blocks.push(current.join("\n"));
        current = [];
      }
    } else if (isBlockBoundary(line) && current.length > 0) {
      // Stay grouped if both lines are blockquotes (keeps quote + author together)
      if (/^>/.test(line) && /^>/.test(current[0])) {
        current.push(line);
      } else {
        blocks.push(current.join("\n"));
        current = [line];
      }
    } else {
      current.push(line);
    }
  }
  if (current.length) blocks.push(current.join("\n"));
  return blocks;
}

// Relative column-width ratios for ":::columns"/":::grid", e.g.
// `:::columns weights="2,1,1"` (a wide first column, two narrow ones) or
// the bare positional form `:::columns 2,1,1`. Returns null (→ every column
// gets an equal share, the previous fixed behavior) when neither is given.
function parseWeights(attrs) {
  const raw = attrs.weights || (attrs._[0] && /^[\d.]+(,[\d.]+)+$/.test(attrs._[0]) ? attrs._[0] : null);
  if (!raw) return null;
  const nums = raw.split(",").map((n) => Number(n.trim())).filter((n) => n > 0);
  return nums.length ? nums : null;
}

// Resolves a directive placeholder (looked up by id in `directives`) into
// its Block AST shape. Returns null for "notes" (already pulled out earlier
// in extractNotes and never reaches here as a slide block).
function resolveDirectiveBlock(id, directives) {
  const d = directives.get(id);
  if (!d) return null;
  const { type, attrs, body } = d;

  switch (type) {
    case "notes":
    case "note":
      return null;

    case "columns":
      return {
        type: "columns",
        weights: parseWeights(attrs),
        columns: splitSegments(body).map((seg) => parseContent(seg, directives)),
      };

    case "grid": {
      const cols = attrs.cols ? Number(attrs.cols) : null;
      return {
        type: "grid",
        cols,
        weights: parseWeights(attrs),
        items: splitSegments(body).map((seg) => parseContent(seg, directives)),
      };
    }

    // A plain "| a | b |" GFM table renders fine on its own with the
    // theme's default styling; wrapping it in ":::table" is only needed to
    // reach for `compact` (tighter rows, smaller type — for a table with
    // more rows than the theme's default row height comfortably fits) or
    // `zebra=false` (a flat background instead of alternating row tints).
    case "table": {
      const table = parseTable(body);
      if (!table) return null;
      return {
        type: "table",
        ...table,
        compact: attrs._.includes("compact"),
        zebra: attrs.zebra !== "false",
      };
    }

    case "chart":
      return { type: "chart", ...parseChartBody(attrs, body) };

    case "quiz":
      return { type: "quiz", ...parseQuizBody(attrs, body) };

    case "gallery":
      return { type: "gallery", ...parseGalleryBody(attrs, body) };

    case "walkthrough":
      return { type: "walkthrough", ...parseWalkthroughBody(attrs, body) };

    case "timeline":
      return { type: "timeline", ...parseTimelineBody(attrs, body) };

    case "video":
      return { type: "video", ...parseVideoBody(attrs, body) };

    default: {
      // Any other directive type (info/warning/success/danger/…) is a callout.
      const html = renderInline(body.trim());
      return { type: "callout", calloutType: type, html, text: stripHtml(html) };
    }
  }
}

function parseContent(text, directives) {
  if (!text.trim()) return [];
  const elements = [];

  const blocks = splitBlocks(text);

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    const dirMatch = isDirectivePlaceholder(trimmed);
    if (dirMatch) {
      const resolved = resolveDirectiveBlock(Number(dirMatch[1]), directives);
      if (resolved) elements.push(resolved);
      continue;
    }

    if (/^```mermaid\n/.test(trimmed)) {
      const code = trimmed
        .replace(/^```mermaid\n/, "")
        .replace(/```$/, "")
        .trim();
      elements.push({ type: "mermaid", code });
      continue;
    }

    const codeMatch = trimmed.match(/^```(\w*)\n([\s\S]*?)```$/);
    if (codeMatch) {
      const lang = codeMatch[1] || "text";
      // Any other diagram-plugin fence language (plantuml/dot/graphviz/d2)
      // is handled the same shape as mermaid — src/plugins/index.js decides
      // which renderer to dispatch to at render time.
      if (diagramFenceLangs().includes(lang)) {
        elements.push({ type: "diagram", engine: lang, code: codeMatch[2].trim() });
      } else {
        elements.push({ type: "code", lang, code: codeMatch[2].trim() });
      }
      continue;
    }

    if (trimmed.startsWith("[DISPLAYMATH:")) {
      const b64 = trimmed.match(/^\[DISPLAYMATH:(.+?):DISPLAYMATH\]$/)?.[1];
      if (b64) {
        elements.push({
          type: "math",
          display: true,
          expr: decodeMathExpr(b64),
        });
        continue;
      }
    }

    if (trimmed.startsWith("[MATH:")) {
      const b64 = trimmed.match(/^\[MATH:(.+?):MATH\]$/)?.[1];
      if (b64) {
        elements.push({
          type: "math",
          display: false,
          expr: decodeMathExpr(b64),
        });
        continue;
      }
    }

    if (/^\|/.test(trimmed)) {
      const table = parseTable(trimmed);
      if (table) {
        elements.push({ type: "table", ...table });
        continue;
      }
    }

    if (/^>/.test(trimmed)) {
      const quote = trimmed.replace(/^>\s?/gm, "").trim();
      const html = renderInline(quote);
      elements.push({
        type: "quote",
        html,
        text: stripHtml(html),
        runs: parseInlineToTextRuns(html),
      });
      continue;
    }

    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
      elements.push({ type: "image", alt: imgMatch[1], src: imgMatch[2] });
      continue;
    }

    // Checked first: a task item ("- [x] done") also matches the generic
    // bullet pattern below, so checking that first would swallow every
    // task list as a plain bullet list with literal "[x]"/"[ ]" text
    // instead of a checkbox.
    if (/^\- \[[ x]\]/.test(trimmed)) {
      elements.push({ type: "tasklist", items: parseTaskList(trimmed) });
      continue;
    }

    if (/^[\-\*\+] /.test(trimmed) || /^\d+\. /.test(trimmed)) {
      elements.push({ type: "list", items: parseList(trimmed) });
      continue;
    }

    const headingMatch = trimmed.match(/^(#{2,4}) ([^\n]+)/);
    if (headingMatch) {
      elements.push({
        type: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      continue;
    }

    const inlineHtml = renderInline(trimmed.replace(/\n+/g, " "));
    elements.push({
      type: "paragraph",
      html: inlineHtml,
      text: stripHtml(inlineHtml),
      runs: parseInlineToTextRuns(inlineHtml),
    });
  }

  return elements;
}

// Private-use-area marker for internal placeholder tokens (escaped
// characters, protected link URLs). Chosen instead of a control character
// like "\0" so it can never collide with real document text and is safe to
// embed directly in source/regexes.
const PLACEHOLDER_MARK = "";
const ESCAPE_RE = /\\([!"#$%&'()*+,./:;<=>?@[\]^_`{|}~\\-])/g;
const ESCAPE_PLACEHOLDER_RE = new RegExp(`${PLACEHOLDER_MARK}(\\d+)${PLACEHOLDER_MARK}`, "g");

// CommonMark lets a backslash escape any ASCII punctuation character so it's
// taken literally instead of as markup (`\*not italic\*`, `\[not a link\]`).
// Protecting these *before* the emphasis/link regexes run (and restoring
// only after they've all finished) means an escaped character can never be
// misread as real markup — matches the pattern already used for math
// placeholders above.
function protectEscapes(text) {
  return text.replace(ESCAPE_RE, (_, ch) => `${PLACEHOLDER_MARK}${ch.charCodeAt(0)}${PLACEHOLDER_MARK}`);
}
function restoreEscapes(text) {
  return text.replace(ESCAPE_PLACEHOLDER_RE, (_, code) => {
    const ch = String.fromCharCode(Number(code));
    // Restore <, >, & as entities rather than raw characters: the raw
    // characters would otherwise be eaten by stripHtml()'s tag-stripping
    // regex, or misread as the start of one of our own <b>/<i>/<a> tags,
    // further down the pipeline.
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === "&") return "&amp;";
    return ch;
  });
}

function escAttr(str) {
  return String(str).replace(/"/g, "&quot;");
}

// Any "<" that isn't part of one of our own emitted tags (<b> <i> <s> <code>
// <a href="..."> </a>) is escaped to an entity. Without this, a stray "<"
// (e.g. "3 < 5", or an autolink form we don't recognize) silently vanishes
// downstream: parseInlineToTextRuns()'s tokenizer only matches "<" as the
// start of one of those known tags or as plain non-"<" text, so an
// unrecognized "<...>" run matches neither alternative and is dropped.
function escapeStrayAngles(html) {
  return html.replace(/<(?!\/?(?:b|i|s|code)>|a(?:\s+href="[^"]*")?>|\/a>)/g, "&lt;");
}

function renderInline(text) {
  let html = protectEscapes(text);

  // Links/autolinks are extracted to placeholders *before* the emphasis
  // regexes run, and rebuilt after. Without this, a URL containing
  // underscores or asterisks (very common — e.g. "/a_b_c" slugs) gets its
  // "_b_" misread as italic markup by the generic `_(.+?)_` pass below,
  // silently corrupting the link.
  const urls = [];
  html = html.replace(/<(https?:\/\/[^\s<>]+)>/g, (_, url) => {
    urls.push(url);
    return `[${url}](${PLACEHOLDER_MARK}URL${urls.length - 1}${PLACEHOLDER_MARK})`;
  });
  html = html.replace(/<([^\s<>@]+@[^\s<>]+\.[^\s<>]+)>/g, (_, email) => {
    urls.push(`mailto:${email}`);
    return `[${email}](${PLACEHOLDER_MARK}URL${urls.length - 1}${PLACEHOLDER_MARK})`;
  });
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
    const already = url.match(new RegExp(`^${PLACEHOLDER_MARK}URL(\\d+)${PLACEHOLDER_MARK}$`));
    const idx = already ? Number(already[1]) : urls.push(url) - 1;
    return `[${label}](${PLACEHOLDER_MARK}URL${idx}${PLACEHOLDER_MARK})`;
  });

  html = html
    .replace(/\*\*\*(.+?)\*\*\*/g, "<b><i>$1</i></b>")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/\*(.+?)\*/g, "<i>$1</i>")
    .replace(/__(.+?)__/g, "<b>$1</b>")
    .replace(/_(.+?)_/g, "<i>$1</i>")
    .replace(/~~(.+?)~~/g, "<s>$1</s>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");

  html = html.replace(
    new RegExp(`\\[([^\\]]+)\\]\\(${PLACEHOLDER_MARK}URL(\\d+)${PLACEHOLDER_MARK}\\)`, "g"),
    (_, label, i) => `<a href="${escAttr(urls[Number(i)])}">${label}</a>`,
  );

  html = escapeStrayAngles(html);
  html = resolveInlineMathPlaceholders(html);
  return restoreEscapes(html);
}

function parseList(text) {
  const lines = text.split("\n");
  const raw = [];

  for (const line of lines) {
    const match = line.match(/^(\s*)(?:[-*+]|\d+\.)\s+(.+)$/);
    if (!match) continue;
    raw.push({
      indentChars: match[1].replace(/\t/g, "    ").length,
      content: match[2],
      ordered: /^\s*\d+\./.test(line),
    });
  }

  // Nesting depth shouldn't assume a fixed 2-space indent — authors commonly
  // use 2, 3 or 4 spaces per level. Use the smallest non-zero indent seen in
  // this list as "one level" so 4-space-indented sub-bullets don't get
  // mistaken for two levels of nesting.
  const unit =
    Math.min(
      ...raw.map((r) => r.indentChars).filter((n) => n > 0),
      Infinity,
    ) || 2;

  return raw.map((r) => {
    const content = renderInline(r.content);
    return {
      indent: r.indentChars > 0 ? Math.round(r.indentChars / unit) : 0,
      text: stripHtml(content),
      html: content,
      ordered: r.ordered,
      runs: parseInlineToTextRuns(content),
    };
  });
}

function parseTaskList(text) {
  return text
    .split("\n")
    .map((line) => {
      const m = line.match(/^- \[([ x])\] (.+)$/);
      if (!m) return null;
      return { checked: m[1] === "x", text: m[2] };
    })
    .filter(Boolean);
}
