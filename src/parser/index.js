// Markdown parser: converts raw markdown into an array of slide objects optimized for PPTX

import { texToUnicode } from "../latex/index.js";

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

// ":::notes"/":::note" is a reserved block type (see parseSpeakerNotes,
// which runs later, per-slide) — excluded here via negative lookahead so it
// isn't swallowed as a *visible* "notes"-type callout first. Without this,
// parseCallouts (which runs globally, before slides are even split) always
// wins the race and speaker notes leak onto the slide as a literal callout
// box instead of becoming hidden presenter notes.
function parseCallouts(text) {
  return text.replace(/:::(?!notes?\b)(\w+)\n([\s\S]*?):::/g, (_, type, content) => {
    return `[CALLOUT:${type}]${content.trim()}[/CALLOUT]`;
  });
}

function parseSpeakerNotes(text) {
  // Same ":::type ... :::" fence convention as parseCallouts (non-greedy
  // content up to the next literal ":::", not up to the first plain
  // newline) — the previous version's terminator matched a bare "\n" as an
  // alternative, so it stopped at the notes' first line and left the
  // closing ":::" fence behind as a stray leaked paragraph in the body.
  const notesMatch = text.match(/:::notes?\n([\s\S]*?):::/);
  if (notesMatch) {
    return {
      notes: notesMatch[1].trim(),
      text: text.replace(/:::notes?\n[\s\S]*?:::/, "").trim(),
    };
  }
  return { notes: null, text };
}

export function parseMarkdown(source, options = {}) {
  let text = source.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  text = renderDisplayMath(text);
  text = renderInlineMath(text);
  text = parseCallouts(text);

  const chunks = splitIntoSlides(text, options);
  return chunks.map((chunk, idx) => parseSlide(chunk, idx));
}

// Splits the document into slide chunks on explicit separators only:
// a line that is just "---" (a horizontal rule, optionally surrounded by
// blank lines) or an `<!-- slide -->` comment, exactly as documented in the
// README. Fence-aware, so a "---" that happens to appear inside a ```code```
// block is never mistaken for a slide break.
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

function parseSlide(rawText, index) {
  const { notes, text } = parseSpeakerNotes(rawText);

  const slide = {
    index,
    raw: text,
    notes,
    type: "content",
    title: null,
    subtitle: null,
    body: [],
    elements: [],
  };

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
    if (rest) slide.body = parseContent(rest);
    return slide;
  }

  if (/^# /.test(lines[0]) && lines.length <= 3) {
    slide.type = "section";
    slide.title = stripHtml(renderInline(lines[0].replace(/^# /, "").trim()));
    const sub = lines.slice(1).join("\n").trim();
    if (sub) slide.subtitle = renderInline(sub);
    return slide;
  }

  if (/^#{1,3} /.test(lines[0])) {
    slide.title = stripHtml(
      renderInline(lines[0].replace(/^#{1,3} /, "").trim()),
    );
    const contentText = lines.slice(1).join("\n").trim();
    if (contentText) slide.body = parseContent(contentText);
  } else {
    slide.body = parseContent(text.trim());
  }

  slide.layout = detectLayout(slide);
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

function parseContent(text) {
  if (!text.trim()) return [];
  const elements = [];

  const blocks = splitBlocks(text);

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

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
      elements.push({
        type: "code",
        lang: codeMatch[1] || "text",
        code: codeMatch[2].trim(),
      });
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

    if (trimmed.startsWith("[CALLOUT:")) {
      const m = trimmed.match(/\[CALLOUT:(\w+)\]([\s\S]*?)\[\/CALLOUT\]/);
      if (m) {
        const html = renderInline(m[2].trim());
        elements.push({
          type: "callout",
          calloutType: m[1],
          html,
          text: stripHtml(html),
        });
        continue;
      }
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

// Most content slides share one generic top-to-bottom "flow" layout (see
// renderFlowSlide in src/ppt/renderer.js), which renders every element in
// slide.body in order and paginates onto "(cont.)" slides on overflow — so
// this only needs to flag the handful of layouts that get special
// side-by-side/full-bleed treatment.
function detectLayout(slide) {
  const types = slide.body.map((e) => e.type);
  if (types.length === 1 && types[0] === "image") return "image-full";
  if (types.includes("image") && types.length > 1) return "image-left";
  if (types.length === 1 && types[0] === "quote") return "quote";
  if (slide.body.length === 0) return "section";
  return "flow";
}
