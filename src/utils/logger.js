// Simple logger with verbose support

let verboseMode = false;

export function setVerbose(v) { verboseMode = !!v; }

export const logger = {
  info:  (...args) => console.log('[md2ppt]', ...args),
  warn:  (...args) => console.warn('[md2ppt] ⚠', ...args),
  error: (...args) => console.error('[md2ppt] ✖', ...args),
  verbose: (...args) => { if (verboseMode) console.log('[md2ppt] ▸', ...args); },
  success: (...args) => console.log('[md2ppt] ✔', ...args),
};
