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
};

export function loadConfig(configPath, cliOverrides = {}) {
  let fileConfig = {};

  // Try explicit path first, then look for md2ppt.config.json in cwd
  const paths = configPath
    ? [configPath]
    : [
        path.join(process.cwd(), 'md2ppt.config.json'),
        path.join(process.cwd(), '.md2pptrc.json'),
      ];

  for (const p of paths) {
    if (fs.existsSync(p)) {
      try {
        fileConfig = JSON.parse(fs.readFileSync(p, 'utf8'));
        break;
      } catch (err) {
        console.warn(`[md2ppt] Warning: could not parse config file ${p}: ${err.message}`);
      }
    }
  }

  return { ...DEFAULTS, ...fileConfig, ...cliOverrides };
}
