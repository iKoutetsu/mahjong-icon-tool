import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

// Edge-flood-fill background remover. Starts from every edge pixel, and floods
// inward any pixel whose color is within `tol` (Euclidean distance in RGB) of
// a rolling reference color. This reliably removes "transparency indicator"
// checkered patterns and uniform solid backgrounds while preserving interior
// content even when that content contains similar gray tones.

const ROOT = 'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit';

// Each entry: file path, tolerance, optional: force-flood-center (for picture
// frames whose interior should also be transparent).
const jobs = [
  { file: '02-frames/frame-wood-outer.png',        tol: 55, floodInterior: true },
  { file: '03-panels/panel-module-main.png',       tol: 55 },
  { file: '03-panels/panel-sub-thin.png',          tol: 55 },
  { file: '04-header/header-wood-bar.png',         tol: 55 },
  { file: '04-header/tab-switcher-container.png',  tol: 55 },
  { file: '04-header/tab-active-highlight.png',    tol: 55 },
  { file: '05-buttons/btn-primary-green.png',      tol: 55 },
  { file: '05-buttons/btn-green-small.png',        tol: 55 },
  { file: '05-buttons/btn-circle-orange.png',      tol: 55 },
  { file: '05-buttons/badge-red-dot.png',          tol: 55 },
  { file: '06-inputs/input-field.png',             tol: 55 },
  { file: '06-inputs/upload-dropzone.png',         tol: 55 },
  { file: '06-inputs/selector-blocks-pair.png',    tol: 55 },
  { file: '07-misc/misc-icons-row.png',            tol: 55 },
];

function colorDist2(r, g, b, cr, cg, cb) {
  const dr = r - cr, dg = g - cg, db = b - cb;
  return dr*dr + dg*dg + db*db;
}

// Determine if a color looks like a neutral background (low saturation).
// Works for light gray, medium gray, and near-black checkered backgrounds.
function isNeutral(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  // Allow any luminance; require very low saturation diff.
  return (mx - mn) <= 12;
}

async function processOne(job) {
  const full = path.join(ROOT, job.file);
  const img = sharp(full).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const out = Buffer.from(data);

  const tol2 = job.tol * job.tol;
  const visited = new Uint8Array(width * height);
  const queue = [];

  // Seed: every edge pixel that looks neutral-gray.
  const seedIfNeutral = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    const i = idx * channels;
    const r = data[i], g = data[i+1], b = data[i+2];
    if (isNeutral(r, g, b)) {
      visited[idx] = 1;
      queue.push(idx);
      out[i+3] = 0;
    }
  };

  for (let x = 0; x < width; x++) {
    seedIfNeutral(x, 0);
    seedIfNeutral(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    seedIfNeutral(0, y);
    seedIfNeutral(width - 1, y);
  }

  // BFS flood.
  while (queue.length) {
    const idx = queue.shift();
    const x = idx % width, y = (idx / width) | 0;
    const i = idx * channels;
    const pr = data[i], pg = data[i+1], pb = data[i+2];
    const neighbors = [[x-1,y],[x+1,y],[x,y-1],[x,y+1]];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const nidx = ny * width + nx;
      if (visited[nidx]) continue;
      const ni = nidx * channels;
      const nr = data[ni], ng = data[ni+1], nb = data[ni+2];
      if (!isNeutral(nr, ng, nb)) continue;
      if (colorDist2(pr, pg, pb, nr, ng, nb) > tol2) continue;
      visited[nidx] = 1;
      out[ni+3] = 0;
      queue.push(nidx);
    }
  }

  // If the asset is a picture frame, also flood from the rough center to clear
  // the interior transparent area (same logic).
  if (job.floodInterior) {
    const cx = (width / 2) | 0, cy = (height / 2) | 0;
    const cidx = cy * width + cx;
    const ci = cidx * channels;
    if (isNeutral(data[ci], data[ci+1], data[ci+2]) && !visited[cidx]) {
      visited[cidx] = 1;
      out[ci+3] = 0;
      const q2 = [cidx];
      while (q2.length) {
        const idx = q2.shift();
        const x = idx % width, y = (idx / width) | 0;
        const i = idx * channels;
        const pr = data[i], pg = data[i+1], pb = data[i+2];
        for (const [nx, ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]) {
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const nidx = ny * width + nx;
          if (visited[nidx]) continue;
          const ni = nidx * channels;
          const nr = data[ni], ng = data[ni+1], nb = data[ni+2];
          if (!isNeutral(nr, ng, nb)) continue;
          if (colorDist2(pr, pg, pb, nr, ng, nb) > tol2) continue;
          visited[nidx] = 1;
          out[ni+3] = 0;
          q2.push(nidx);
        }
      }
    }
  }

  // Second pass: globally nuke any remaining neutral-gray pixel. All intended
  // UI content in this kit is non-neutral (colored), so killing broadly-neutral
  // pixels cleanly removes both the light checkerboard tiles AND the darker
  // drop-shadow-over-checker residue trapped behind anti-aliased edges.
  const neutralBroad = (r, g, b) => (Math.max(r,g,b) - Math.min(r,g,b)) <= 14;
  for (let p = 0; p < width * height; p++) {
    const i = p * channels;
    if (out[i+3] === 0) continue;
    const r = data[i], g = data[i+1], b = data[i+2];
    if (neutralBroad(r, g, b)) {
      const lum = (r + g + b) / 3;
      if (lum >= 90) out[i+3] = 0; // catch shadow-over-checker residue too
    }
  }

  // Third pass: fractional-alpha feather. For any still-opaque pixel whose 4
  // orthogonal neighbors are all transparent, drop its alpha to 0 as well
  // (kills isolated stragglers that survived both passes).
  const tmp = Buffer.from(out);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const i = idx * channels;
      if (tmp[i+3] === 0) continue;
      const up = tmp[((y-1)*width + x) * channels + 3];
      const dn = tmp[((y+1)*width + x) * channels + 3];
      const lt = tmp[(y*width + (x-1)) * channels + 3];
      const rt = tmp[(y*width + (x+1)) * channels + 3];
      if (up === 0 && dn === 0 && lt === 0 && rt === 0) out[i+3] = 0;
    }
  }

  const cleaned = await sharp(out, { raw: { width, height, channels } })
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 })
    .png()
    .toFile(full.replace(/\.png$/i, '-clean.png'));

  let removed = 0;
  for (let i = 3; i < out.length; i += channels) if (out[i] === 0) removed++;
  const pct = (removed * 100 / (width * height)).toFixed(1);
  console.log(job.file.padEnd(44), `${cleaned.width}x${cleaned.height}`.padStart(10), 'bg removed:', pct + '%');
}

for (const j of jobs) {
  try { await processOne(j); }
  catch (e) { console.error('FAIL', j.file, e.message); }
}
console.log('Done.');
