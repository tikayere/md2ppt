// Graphviz diagram plugin (` ```dot ` / ` ```graphviz ` fence).
//
// Shells out to the `dot` CLI with `-Tpng`, piping the diagram source on
// stdin and reading a PNG directly off stdout — no SVG intermediate, so
// there's nothing to rasterize (see src/plugins/mermaid.js's header note on
// why that matters under Node/pptxgenjs).
//
// Themed by injecting graph/node/edge attribute statements right after the
// diagram's opening "{" — `bgcolor`, default `fontname`, and node/edge
// `color` derived from the active presentation theme.

import { checkCliAvailable, runCli, extractErrorDetail, renderPlaceholder, logUnavailable } from "./shell.js";
import { logger } from "../utils/logger.js";

const INSTALL_HINT = "install Graphviz (e.g. \"choco install graphviz\" / \"brew install graphviz\" / \"apt install graphviz\") so a \"dot\" command is on PATH";
const renderCache = new Map();

function withTheme(code, theme) {
  const c = theme.colors;
  const attrs = [
    `bgcolor="#${c.background}"`,
    `fontname="${theme.fonts.body}"`,
    `node [fontname="${theme.fonts.body}", color="#${c.accent}", fontcolor="#${c.body}", style="filled", fillcolor="#${c.accentLight}"]`,
    `edge [color="#${c.accent}", fontcolor="#${c.body}"]`,
  ].join(";\n  ");

  const braceIdx = code.indexOf("{");
  if (braceIdx === -1) return code;
  return `${code.slice(0, braceIdx + 1)}\n  ${attrs};\n${code.slice(braceIdx + 1)}`;
}

async function render(code, theme) {
  const background = `#${theme.colors.background}`;
  const cacheKey = JSON.stringify({ code, background });
  if (renderCache.has(cacheKey)) return renderCache.get(cacheKey);

  const status = checkCliAvailable("dot", ["-V"]);
  if (!status.available) {
    logUnavailable("Graphviz", status.reason, INSTALL_HINT);
    const result = await renderPlaceholder({
      label: "Graphviz",
      reason: status.reason,
      installHint: INSTALL_HINT,
      firstLine: code.split("\n")[0],
      background,
    });
    renderCache.set(cacheKey, result);
    return result;
  }

  const themed = withTheme(code, theme);
  const result = runCli("dot", ["-Tpng"], { input: themed, timeout: 20000 });

  let out;
  if (!result.error && result.status === 0 && result.stdout && result.stdout.length > 0) {
    out = `image/png;base64,${Buffer.from(result.stdout).toString("base64")}`;
  } else {
    const detail = result.error
      ? `${result.error.code || result.error.message}`
      : extractErrorDetail(result.stderr) || `exit code ${result.status}`;
    logger.warn(`Graphviz render failed: ${detail}`);
    out = await renderPlaceholder({
      label: "Graphviz",
      reason: detail,
      installHint: INSTALL_HINT,
      firstLine: code.split("\n")[0],
      background,
    });
  }

  renderCache.set(cacheKey, out);
  return out;
}

export const graphvizPlugin = {
  name: "graphviz",
  fenceLangs: ["dot", "graphviz"],
  render,
};
