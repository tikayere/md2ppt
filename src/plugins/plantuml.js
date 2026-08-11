// PlantUML diagram plugin (` ```plantuml ` fence).
//
// Shells out to the `plantuml` CLI (Java-based; the JAR is commonly wrapped
// in a `plantuml` shim by package managers — see README for install
// options) with `-tpng -pipe`, which reads the diagram source on stdin and
// writes a PNG directly to stdout. This sidesteps the SVG-under-Node
// problem entirely (see src/plugins/mermaid.js's header note) — there's no
// intermediate SVG to rasterize at all.
//
// Themed via `skinparam` lines derived from the active presentation theme,
// injected right after the `@startuml` line (or the whole diagram is
// auto-wrapped in `@startuml`/`@enduml` if the author omitted it, mirroring
// how bare Mermaid code doesn't need a wrapper either).

import { checkCliAvailable, runCli, extractErrorDetail, renderPlaceholder, logUnavailable } from "./shell.js";
import { logger } from "../utils/logger.js";

const INSTALL_HINT = "install Java + PlantUML (e.g. \"choco install plantuml\" / \"brew install plantuml\") so a \"plantuml\" command is on PATH";
const renderCache = new Map();

function buildSkinparams(theme) {
  const c = theme.colors;
  return [
    `skinparam backgroundColor #${c.background}`,
    `skinparam defaultFontName ${theme.fonts.body}`,
    `skinparam ArrowColor #${c.accent}`,
    `skinparam BorderColor #${c.accent}`,
    `skinparam ClassBorderColor #${c.accent}`,
    `skinparam ClassBackgroundColor #${c.accentLight}`,
    `skinparam ActorBorderColor #${c.accent}`,
    `skinparam ActorBackgroundColor #${c.accentLight}`,
    `skinparam ParticipantBorderColor #${c.accent}`,
    `skinparam ParticipantBackgroundColor #${c.accentLight}`,
    `skinparam SequenceLifeLineBorderColor #${c.accent}`,
    `skinparam NoteBackgroundColor #${c.calloutInfo}`,
    `skinparam NoteBorderColor #${c.calloutInfoBorder}`,
    `skinparam FontColor #${c.body}`,
    `skinparam TitleFontColor #${c.title}`,
  ].join("\n");
}

function withTheme(code, theme) {
  const skinparams = buildSkinparams(theme);
  const trimmed = code.trim();
  if (/^@startuml/.test(trimmed)) {
    return trimmed.replace(/^@startuml[^\n]*/, (line) => `${line}\n${skinparams}`);
  }
  return `@startuml\n${skinparams}\n${trimmed}\n@enduml`;
}

async function render(code, theme) {
  const background = `#${theme.colors.background}`;
  const cacheKey = JSON.stringify({ code, background });
  if (renderCache.has(cacheKey)) return renderCache.get(cacheKey);

  // PlantUML's own "-version" command routinely exits non-zero — e.g. it
  // prints a "Warning: cannot determine dot version" and exits 254 against
  // some perfectly-working Graphviz installs (reproduced with PlantUML
  // 1.2020.02 + Graphviz 14) — even though PlantUML itself works fine and
  // -tpng rendering exits 0. Trusting the exit code alone here produces a
  // false "not installed" for a tool that's actually installed and working,
  // so treat any run that printed PlantUML's own version banner as
  // available regardless of exit code.
  const status = checkCliAvailable("plantuml", ["-version"], {
    isAvailable: (r) => /plantuml version/i.test(String(r.stdout || "")),
  });
  if (!status.available) {
    logUnavailable("PlantUML", status.reason, INSTALL_HINT);
    const result = await renderPlaceholder({
      label: "PlantUML",
      reason: status.reason,
      installHint: INSTALL_HINT,
      firstLine: code.split("\n")[0],
      background,
    });
    renderCache.set(cacheKey, result);
    return result;
  }

  const themed = withTheme(code, theme);
  const result = runCli("plantuml", ["-tpng", "-pipe", "-charset", "UTF-8"], { input: themed, timeout: 30000 });

  let out;
  if (!result.error && result.status === 0 && result.stdout && result.stdout.length > 0) {
    out = `image/png;base64,${Buffer.from(result.stdout).toString("base64")}`;
  } else {
    const detail = result.error
      ? `${result.error.code || result.error.message}`
      : extractErrorDetail(result.stderr) || `exit code ${result.status}`;
    logger.warn(`PlantUML render failed: ${detail}`);
    out = await renderPlaceholder({
      label: "PlantUML",
      reason: detail,
      installHint: INSTALL_HINT,
      firstLine: code.split("\n")[0],
      background,
    });
  }

  renderCache.set(cacheKey, out);
  return out;
}

export const plantumlPlugin = {
  name: "plantuml",
  fenceLangs: ["plantuml"],
  render,
};
