// D2 diagram plugin (` ```d2 ` fence).
//
// Shells out to the `d2` CLI, which renders to SVG (its native output
// format — PNG export in D2 depends on an extra headless-browser package
// that isn't guaranteed to be installed). The SVG is then rasterized to a
// real PNG via `sharp` before it ever reaches pptxgenjs — the same fix
// already applied once to Mermaid's placeholder path (see
// src/plugins/mermaid.js's header note: pptxgenjs silently discards SVG
// under Node).
//
// Themed via D2's built-in numeric `--theme` ids: 0 ("Neutral default") for
// light presentation themes, 200 ("Dark Mauve") for dark ones — an
// approximation (D2 doesn't take arbitrary hex overrides from the CLI the
// way Mermaid/PlantUML/Graphviz do), close enough that a diagram doesn't
// look like a stark white box dropped onto a dark slide.

import { writeFileSync, readFileSync, existsSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import sharp from "sharp";
import { checkCliAvailable, runCli, extractErrorDetail, renderPlaceholder, logUnavailable } from "./shell.js";
import { logger } from "../utils/logger.js";

const INSTALL_HINT = "install D2 (see https://d2lang.com/tour/install) so a \"d2\" command is on PATH";
const renderCache = new Map();

function isDarkBackground(hexColor) {
  const hex = hexColor.replace("#", "");
  const r = parseInt(hex.slice(0, 2), 16) || 0;
  const g = parseInt(hex.slice(2, 4), 16) || 0;
  const b = parseInt(hex.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5;
}

async function render(code, theme) {
  const background = `#${theme.colors.background}`;
  const cacheKey = JSON.stringify({ code, background });
  if (renderCache.has(cacheKey)) return renderCache.get(cacheKey);

  const status = checkCliAvailable("d2", ["--version"]);
  if (!status.available) {
    logUnavailable("D2", status.reason, INSTALL_HINT);
    const result = await renderPlaceholder({
      label: "D2",
      reason: status.reason,
      installHint: INSTALL_HINT,
      firstLine: code.split("\n")[0],
      background,
    });
    renderCache.set(cacheKey, result);
    return result;
  }

  const themeId = isDarkBackground(theme.colors.background) ? "200" : "0";
  const workDir = mkdtempSync(join(tmpdir(), "slidecraft-d2-"));
  const inFile = join(workDir, "diagram.d2");
  const outFile = join(workDir, "diagram.svg");

  let out;
  try {
    writeFileSync(inFile, code, "utf8");
    const result = runCli("d2", ["--theme", themeId, inFile, outFile], { timeout: 30000 });

    if (existsSync(outFile)) {
      const svgBuf = readFileSync(outFile);
      const pngBuf = await sharp(svgBuf, { density: 200 }).png().toBuffer();
      out = `image/png;base64,${pngBuf.toString("base64")}`;
    } else {
      const detail = result.error
        ? `${result.error.code || result.error.message}`
        : extractErrorDetail(result.stderr) || `exit code ${result.status}`;
      logger.warn(`D2 render failed: ${detail}`);
      out = await renderPlaceholder({
        label: "D2",
        reason: detail,
        installHint: INSTALL_HINT,
        firstLine: code.split("\n")[0],
        background,
      });
    }
  } catch (err) {
    logger.warn(`D2 render failed: ${err.message}`);
    out = await renderPlaceholder({
      label: "D2",
      reason: err.message,
      installHint: INSTALL_HINT,
      firstLine: code.split("\n")[0],
      background,
    });
  } finally {
    try {
      rmSync(workDir, { recursive: true, force: true });
    } catch {}
  }

  renderCache.set(cacheKey, out);
  return out;
}

export const d2Plugin = {
  name: "d2",
  fenceLangs: ["d2"],
  render,
};
