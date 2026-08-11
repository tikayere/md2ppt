// Configuration loader

import fs from 'fs';
import path from 'path';

const DEFAULTS = {
  theme: 'minimal',
  themeFile: null,
  layout: 'wide',   // 16:9
  slideNumbers: true,
  toc: false,
  footer: '',
  logo: null,
  accentColor: null,
  splitOnH1: true,
  title: null,
  author: null,
  date: null,
  basePath: '',
  quizAnswers: false, // reveal the correct option on ":::quiz" slides
};

export function loadConfig(configPath, cliOverrides = {}) {
  let fileConfig = {};

  // Try explicit path first, then look for slidecraft.config.json in cwd
  // (falling back to the old "md2ppt.config.json" name so existing configs
  // keep working after the rename).
  const paths = configPath
    ? [configPath]
    : [
        path.join(process.cwd(), 'slidecraft.config.json'),
        path.join(process.cwd(), '.slidecraftrc.json'),
        path.join(process.cwd(), 'md2ppt.config.json'),
      ];

  for (const p of paths) {
    if (fs.existsSync(p)) {
      try {
        fileConfig = JSON.parse(fs.readFileSync(p, 'utf8'));
        break;
      } catch (err) {
        console.warn(`[slidecraft] Warning: could not parse config file ${p}: ${err.message}`);
      }
    }
  }

  return { ...DEFAULTS, ...fileConfig, ...cliOverrides };
}
