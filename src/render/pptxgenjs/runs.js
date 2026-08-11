// Converts the small inline-HTML vocabulary the parser produces (<b>, <i>,
// <s>, <code>, <a href="...">) into an array of pptxgenjs text runs, so
// bold/italic/strikethrough/links/inline-code actually render instead of
// being silently stripped down to plain text.
//
// `codeStyle` is either a bare font-face string (legacy shorthand, still
// used by callers that just want `<code>` in the code font with no extra
// styling) or `{ fontFace, color, highlight }` for the fuller "inline code
// pill" look — a tinted background plus an accent-colored foreground, the
// same visual language as the fenced code block "card" so `` `inline` ``
// reads as code at a glance instead of just switching font.
export function htmlToRuns(html, baseOptions = {}, codeStyle = null) {
  const code = typeof codeStyle === "string" ? { fontFace: codeStyle } : codeStyle || {};
  const decode = (str) =>
    str
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");

  if (!html) return [{ text: "", options: { ...baseOptions } }];

  const tokens = html.match(/<\/?[a-z]+(?:\s+href="[^"]*")?>|[^<]+/gi) || [html];
  const runs = [];
  const stack = [];
  let href = null;

  for (const tok of tokens) {
    const openMatch = tok.match(/^<([a-z]+)(?:\s+href="([^"]*)")?>$/i);
    const closeMatch = tok.match(/^<\/([a-z]+)>$/i);

    if (openMatch) {
      stack.push(openMatch[1].toLowerCase());
      if (openMatch[2] !== undefined) href = openMatch[2];
      continue;
    }
    if (closeMatch) {
      const tag = closeMatch[1].toLowerCase();
      const idx = stack.lastIndexOf(tag);
      if (idx !== -1) stack.splice(idx, 1);
      if (tag === "a") href = null;
      continue;
    }

    const text = decode(tok);
    if (!text) continue;

    const options = { ...baseOptions };
    if (stack.includes("b")) options.bold = true;
    if (stack.includes("i")) options.italic = true;
    if (stack.includes("s")) options.strike = true;
    if (stack.includes("code")) {
      if (code.fontFace) options.fontFace = code.fontFace;
      if (code.color) options.color = code.color;
      if (code.highlight) options.highlight = code.highlight;
    }
    if (href) options.hyperlink = { url: href };

    runs.push({ text, options });
  }

  return runs.length ? runs : [{ text: decode(stripHtml(html)), options: { ...baseOptions } }];
}

function stripHtml(html) {
  return html.replace(/<[^>]+>/g, "").trim();
}
