import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

// Slice each cleaned UI asset into a 9-patch (corner/edge/center PNGs) and emit
// a companion JSON describing the slice inset coordinates (Android/CSS
// border-image style). Assets where 9-slicing does NOT make sense (icons, full
// landscape background, solid felt) are exported whole only.

const ROOT = 'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit';
const OUT = path.join(ROOT, 'sliced');

const jobs = [
  { file: '02-frames/frame-wood-outer-clean.png',       name: 'frame-wood-outer',       insets: 'auto' },
  { file: '03-panels/panel-module-main-clean.png',      name: 'panel-module-main',      insets: 'auto' },
  { file: '03-panels/panel-sub-thin-clean.png',         name: 'panel-sub-thin',         insets: 'auto-pill' },
  { file: '04-header/header-wood-bar-clean.png',        name: 'header-wood-bar',        insets: 'auto-horizontal' },
  { file: '04-header/tab-switcher-container-clean.png', name: 'tab-switcher-container', insets: 'auto-pill' },
  { file: '04-header/tab-active-highlight-clean.png',   name: 'tab-active-highlight',   insets: 'auto-pill' },
  { file: '05-buttons/btn-primary-green-clean.png',     name: 'btn-primary-green',      insets: 'auto-pill' },
  { file: '05-buttons/btn-green-small-clean.png',       name: 'btn-green-small',        insets: 'auto-pill' },
  { file: '06-inputs/input-field-clean.png',            name: 'input-field',            insets: 'auto-pill' },
  { file: '06-inputs/upload-dropzone-clean.png',        name: 'upload-dropzone',        insets: 'auto' },
];

// Compute default insets based on asset kind. Insets are clamped so each pair
// (top+bottom, left+right) never consumes the whole dimension — we always
// reserve at least 2 px for the stretchable middle row/column.
function insetsFor(kind, width, height) {
  let t, r, b, l;
  if (kind === 'auto-pill') {
    // Pill: capture the full rounded cap on the short axis, less on long axis.
    const cap = Math.floor(height / 2);
    t = cap; b = cap; l = cap; r = cap;
  } else if (kind === 'auto-horizontal') {
    t = Math.floor(height * 0.4);
    b = Math.floor(height * 0.4);
    l = Math.min(60, Math.floor(width * 0.08));
    r = l;
  } else {
    // 'auto' — corners sized ~ 18% of shortest side (captures ornate flourish).
    const c = Math.floor(Math.min(width, height) * 0.18);
    t = c; b = c; l = c; r = c;
  }
  const clamp = (a, total) => Math.max(2, Math.min(a, Math.floor((total - 2) / 2)));
  t = clamp(t, height); b = clamp(b, height);
  l = clamp(l, width);  r = clamp(r, width);
  return { top: t, right: r, bottom: b, left: l };
}

async function sliceOne(job) {
  const full = path.join(ROOT, job.file);
  const img = sharp(full);
  const meta = await img.metadata();
  const w = meta.width, h = meta.height;
  const insets = insetsFor(job.insets, w, h);

  const outDir = path.join(OUT, job.name);
  await fs.mkdir(outDir, { recursive: true });

  // Copy the whole cleaned asset too for convenience.
  await img.clone().png().toFile(path.join(outDir, `${job.name}.png`));

  const { top, right, bottom, left } = insets;
  const midW = Math.max(1, w - left - right);
  const midH = Math.max(1, h - top - bottom);

  const pieces = [
    { name: 'tl',     left: 0,          top: 0,              width: left,  height: top    },
    { name: 'tc',     left: left,       top: 0,              width: midW,  height: top    },
    { name: 'tr',     left: w - right,  top: 0,              width: right, height: top    },
    { name: 'ml',     left: 0,          top: top,            width: left,  height: midH   },
    { name: 'mc',     left: left,       top: top,            width: midW,  height: midH   },
    { name: 'mr',     left: w - right,  top: top,            width: right, height: midH   },
    { name: 'bl',     left: 0,          top: h - bottom,     width: left,  height: bottom },
    { name: 'bc',     left: left,       top: h - bottom,     width: midW,  height: bottom },
    { name: 'br',     left: w - right,  top: h - bottom,     width: right, height: bottom },
  ];

  for (const p of pieces) {
    if (p.width <= 0 || p.height <= 0) continue;
    await sharp(full)
      .extract({ left: p.left, top: p.top, width: p.width, height: p.height })
      .png()
      .toFile(path.join(outDir, `${job.name}-${p.name}.png`));
  }

  const meta9 = {
    asset: job.name,
    source: path.basename(full),
    fullSize: { width: w, height: h },
    insets,
    notes: [
      'Corners (tl/tr/bl/br) are fixed-size, never stretched.',
      'Top/bottom center edges (tc/bc) stretch horizontally only.',
      'Left/right middle edges (ml/mr) stretch vertically only.',
      'Middle center (mc) stretches in both directions (the fill).',
      'For CSS border-image: use the full PNG, slice with the 4 inset values.',
      'For Android 9-patch: convert insets to .9.png stretch markers.',
    ],
  };
  await fs.writeFile(path.join(outDir, `${job.name}.9slice.json`), JSON.stringify(meta9, null, 2));
  console.log(job.name.padEnd(32), `${w}x${h}`.padStart(10), 'insets=', JSON.stringify(insets));
}

await fs.mkdir(OUT, { recursive: true });
for (const j of jobs) {
  try { await sliceOne(j); }
  catch (e) { console.error('FAIL', j.file, e.message); }
}
console.log('Slicing complete.');
