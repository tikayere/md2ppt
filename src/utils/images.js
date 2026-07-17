// Image utilities: fetch remote or local images and return base64 data URIs

import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const cache = new Map();

/**
 * Fetch an image (local path or URL) and return a base64 data URI string
 * suitable for pptxgenjs addImage({ data: ... }).
 */
export async function fetchImageBase64(src, basePath = '') {
  if (cache.has(src)) return cache.get(src);

  let buffer;
  let mimeType;

  if (/^https?:\/\//.test(src)) {
    // Remote image — Node 18+ ships a native `fetch`, so no extra HTTP
    // dependency is needed. Native fetch has no built-in request-timeout
    // option (unlike node-fetch's old `{ timeout }`), so one is applied
    // explicitly via AbortController — otherwise an unreachable host would
    // hang the whole conversion indefinitely instead of failing after 10s.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let res;
    try {
      res = await fetch(src, { signal: controller.signal });
    } catch (err) {
      if (err.name === 'AbortError') throw new Error(`Timed out fetching image: ${src}`);
      throw new Error(`Failed to fetch image: ${src} (${err.message})`);
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`Failed to fetch image: ${src} (${res.status})`);
    buffer = Buffer.from(await res.arrayBuffer());
    mimeType = res.headers.get('content-type') || guessMime(src);
  } else {
    // Local image
    const resolved = path.isAbsolute(src) ? src : path.join(basePath || process.cwd(), src);
    if (!fs.existsSync(resolved)) throw new Error(`Image not found: ${resolved}`);
    buffer = fs.readFileSync(resolved);
    mimeType = guessMime(resolved);
  }

  // Convert SVG → PNG for maximum compatibility with older PowerPoint versions
  if (mimeType === 'image/svg+xml') {
    try {
      buffer = await sharp(buffer).png().toBuffer();
      mimeType = 'image/png';
    } catch {
      // Keep as SVG if sharp can't handle it
    }
  }

  // Convert GIF → PNG (first frame)
  if (mimeType === 'image/gif') {
    try {
      buffer = await sharp(buffer, { animated: false }).png().toBuffer();
      mimeType = 'image/png';
    } catch {}
  }

  // Convert WebP → PNG for older PowerPoint
  if (mimeType === 'image/webp') {
    try {
      buffer = await sharp(buffer).png().toBuffer();
      mimeType = 'image/png';
    } catch {}
  }

  const b64 = buffer.toString('base64');
  const result = `${mimeType};base64,${b64}`;
  cache.set(src, result);
  return result;
}

/**
 * Get image dimensions (width, height) in pixels.
 */
export async function getImageDimensions(buffer) {
  try {
    const meta = await sharp(buffer).metadata();
    return { width: meta.width || 800, height: meta.height || 600 };
  } catch {
    return { width: 800, height: 600 };
  }
}

function guessMime(src) {
  const ext = path.extname(src).toLowerCase().replace('.', '');
  const map = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    webp: 'image/webp',
    bmp: 'image/bmp',
  };
  return map[ext] || 'image/png';
}
