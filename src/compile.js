// Top-level pipeline: markdown source → Presentation AST → themed PPTX.
// (Formerly src/renderer/index.js — renamed to reflect the "presentation
// compiler" framing: parse, plan layout, render, all driven from here.)

import fs from "fs";
import path from "path";
import { parseMarkdown } from "./parser/index.js";
import { renderPresentation } from "./render/pptxgenjs/index.js";
import { getTheme, hasTheme, loadThemeFile, applyConfigOverrides } from "./themes/index.js";
import { logger } from "./utils/logger.js";

export async function compile(inputPath, outputPath, config = {}) {
  // ── 1. Read input ──────────────────────────────────────────────────────
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Input file not found: ${inputPath}`);
  }

  const source = fs.readFileSync(inputPath, "utf8");
  logger.verbose(`Read ${source.length} bytes from ${inputPath}`);

  config.basePath = config.basePath || path.dirname(path.resolve(inputPath));

  // ── 2. Parse markdown → Presentation AST ───────────────────────────────
  logger.verbose("Parsing markdown…");
  const slides = parseMarkdown(source, { splitOnH1: config.splitOnH1 !== false });
  logger.verbose(`Parsed ${slides.length} slide(s)`);

  if (slides.length === 0) {
    throw new Error("No slides found. Is the input file empty?");
  }

  // ── 3. Resolve theme ─────────────────────────────────────────────────────
  let baseTheme;
  if (config.themeFile) {
    const themeFilePath = path.isAbsolute(config.themeFile) ? config.themeFile : path.resolve(process.cwd(), config.themeFile);
    baseTheme = loadThemeFile(themeFilePath);
  } else {
    if (config.theme && !hasTheme(config.theme)) {
      logger.warn(`Unknown theme "${config.theme}" — falling back to "minimal". Run --list-themes to see available themes.`);
    }
    baseTheme = getTheme(config.theme || "minimal");
  }
  const theme = applyConfigOverrides(baseTheme, config);
  logger.verbose(`Using theme: ${theme.name}`);

  // ── 4. Plan layout + render → pptxgenjs presentation ────────────────────
  logger.verbose("Rendering slides…");
  const pres = await renderPresentation(slides, theme, config);

  // ── 5. Write output ──────────────────────────────────────────────────────
  const outDir = path.dirname(path.resolve(outputPath));
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  await pres.writeFile({ fileName: outputPath });
  logger.verbose(`Wrote ${outputPath}`);

  return { slides: slides.length, outputPath };
}
