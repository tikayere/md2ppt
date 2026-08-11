#!/usr/bin/env node
// slidecraft CLI — presentation compiler: Markdown (+ directives) → PPTX

import { Command } from 'commander';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { dirname, resolve, basename, extname } from 'path';
import { watch } from 'chokidar';
import fs from 'fs';

import { compile } from '../compile.js';
import { listThemes } from '../themes/index.js';
import { loadConfig } from '../utils/config.js';
import { logger, setVerbose } from '../utils/logger.js';
import { renderPreview } from '../preview/index.js';
import { scaffoldTheme, validateThemeFile } from '../themes/scaffold.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const require = createRequire(import.meta.url);

// Read version from package.json
const pkg = JSON.parse(fs.readFileSync(resolve(__dirname, '../../package.json'), 'utf8'));

const program = new Command();

program
  .name('slidecraft')
  .description('Presentation compiler: Markdown (+ directives) to professional PowerPoint presentations')
  .version(pkg.version, '-v, --version', 'output the current version');

program
  .argument('[input]', 'input Markdown file')
  .option('-o, --output <file>', 'output .pptx file path')
  .option('--theme <name>', 'theme name (minimal, professional, dark, academic, modern)', 'minimal')
  .option('--theme-file <path>', 'path to a custom theme JSON file (overrides --theme)')
  .option('--layout <type>', 'slide layout: wide (16:9) or standard (4:3)', 'wide')
  .option('--list-themes', 'list available themes and exit')
  .option('--toc', 'generate a table of contents / agenda slide')
  .option('--no-slide-numbers', 'disable slide numbers')
  .option('--footer <text>', 'footer text on every slide')
  .option('--logo <path>', 'path to logo image')
  .option('--accent-color <hex>', 'override accent color (e.g. #2563EB)')
  .option('--author <name>', 'presentation author')
  .option('--title <title>', 'presentation title')
  .option('--config <path>', 'path to config file (default: slidecraft.config.json)')
  .option('--quiz-answers', 'reveal the correct option on ":::quiz" slides')
  .option('--watch', 'watch for file changes and re-generate')
  .option('--preview [dir]', 'also render slide preview PNGs (requires LibreOffice); optional output dir')
  .option('--verbose', 'enable verbose logging')
  .action(async (input, opts) => {
    // ── List themes ──────────────────────────────────────────────────────────
    if (opts.listThemes) {
      console.log('\nAvailable themes:\n');
      listThemes().forEach(t => {
        console.log(`  ${t.name.padEnd(16)} ${t.displayName.padEnd(22)} ${t.description}`);
      });
      console.log();
      process.exit(0);
    }

    if (!input) {
      program.help();
      process.exit(1);
    }

    if (opts.verbose) setVerbose(true);

    // ── Resolve config ───────────────────────────────────────────────────────
    const cliOverrides = {};
    if (opts.theme)          cliOverrides.theme = opts.theme;
    if (opts.themeFile)      cliOverrides.themeFile = opts.themeFile;
    if (opts.layout)         cliOverrides.layout = opts.layout;
    if (opts.toc)            cliOverrides.toc = true;
    if (opts.slideNumbers === false) cliOverrides.slideNumbers = false;
    if (opts.footer)         cliOverrides.footer = opts.footer;
    if (opts.logo)           cliOverrides.logo = opts.logo;
    if (opts.accentColor)    cliOverrides.accentColor = opts.accentColor.replace('#', '');
    if (opts.author)         cliOverrides.author = opts.author;
    if (opts.title)          cliOverrides.title = opts.title;
    if (opts.quizAnswers)    cliOverrides.quizAnswers = true;

    if (opts.layout && !['wide', 'standard'].includes(opts.layout)) {
      logger.error(`Invalid --layout "${opts.layout}" — must be "wide" or "standard".`);
      process.exit(1);
    }
    if (cliOverrides.accentColor && !/^[0-9a-fA-F]{6}$/.test(cliOverrides.accentColor)) {
      logger.error(`Invalid --accent-color "${opts.accentColor}" — expected a 6-digit hex value, e.g. "#2563EB".`);
      process.exit(1);
    }

    const config = loadConfig(opts.config, cliOverrides);

    // ── Resolve output path ──────────────────────────────────────────────────
    const outputPath = opts.output ||
      basename(input, extname(input)) + '.pptx';

    // ── Convert ──────────────────────────────────────────────────────────────
    const run = async () => {
      const start = Date.now();
      try {
        logger.info(`Converting ${input}…`);
        const result = await compile(input, outputPath, { ...config });
        const elapsed = ((Date.now() - start) / 1000).toFixed(1);
        logger.success(`Generated ${result.slides} slide(s) → ${outputPath} (${elapsed}s)`);
        if (opts.preview) {
          const previewDir = typeof opts.preview === 'string'
            ? opts.preview
            : outputPath.replace(/\.pptx$/i, '') + '.preview';
          runPreview(outputPath, previewDir);
        }
      } catch (err) {
        logger.error(err.message);
        if (opts.verbose) console.error(err);
        if (!opts.watch) process.exit(1);
      }
    };

    await run();

    // ── Watch mode ───────────────────────────────────────────────────────────
    if (opts.watch) {
      logger.info(`Watching ${input} for changes… (Ctrl+C to stop)`);
      const watcher = watch(input, { persistent: true, ignoreInitial: true });
      watcher.on('change', async () => {
        logger.info(`File changed, regenerating…`);
        await run();
      });
      watcher.on('error', err => logger.error('Watch error:', err.message));
    }
  });

// Best-effort: never throws, never exits the process — a missing
// LibreOffice install shouldn't turn `--preview` into a hard failure for a
// compile that otherwise succeeded fine.
function runPreview(pptxPath, outDir) {
  const res = renderPreview(pptxPath, outDir);
  if (!res.ok) {
    logger.warn(`Preview skipped: ${res.reason}`);
    return;
  }
  const summary = res.kind === 'png'
    ? `${res.files.length} slide PNG(s)`
    : 'combined PDF (install poppler-utils for per-slide PNGs)';
  logger.success(`Preview (${summary}) → ${outDir}`);
  if (res.note) logger.info(res.note);
}

program
  .command('preview <file>')
  .description('render slide preview PNGs for an existing .pptx (requires LibreOffice)')
  .option('-o, --outdir <dir>', 'output directory for preview images (default: <file>.preview/)')
  .action((file, opts) => {
    const outDir = opts.outdir || resolve(file).replace(/\.pptx$/i, '') + '.preview';
    runPreview(resolve(file), outDir);
  });

const themeCmd = program.command('theme').description('theme file helpers');

themeCmd
  .command('init [file]')
  .description('scaffold a custom theme JSON file (default: my-theme.json)')
  .option('--extends <name>', 'built-in theme to extend', 'minimal')
  .option('--force', 'overwrite the file if it already exists')
  .action((file, opts) => {
    const outFile = resolve(file || 'my-theme.json');
    if (fs.existsSync(outFile) && !opts.force) {
      logger.error(`"${outFile}" already exists. Pass --force to overwrite it.`);
      process.exit(1);
    }
    try {
      scaffoldTheme(outFile, opts.extends);
      logger.success(`Wrote ${outFile} — edit it, then run with --theme-file ${outFile}`);
    } catch (err) {
      logger.error(err.message);
      process.exit(1);
    }
  });

themeCmd
  .command('validate <file>')
  .description('check a custom theme JSON file for unknown/misspelled keys')
  .action((file) => {
    const problems = validateThemeFile(resolve(file));
    if (problems.length === 0) {
      logger.success(`${file}: no problems found.`);
      return;
    }
    problems.forEach(p => logger.warn(p));
    process.exit(1);
  });

program.parse(process.argv);
