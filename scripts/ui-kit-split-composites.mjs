import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

// Split composite PNGs (multiple icons / states baked in a single image) into
// individual asset files.

const ROOT = 'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit';

async function tightBBoxOfAlpha(buf, width, height, channels, x0, y0, x1, y1) {
  let minX = x1, minY = y1, maxX = x0, maxY = y0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const a = buf[(y * width + x) * channels + 3];
      if (a > 10) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

async function splitHorizontalInto(file, labels, outDir) {
  const buf = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { data, info } = buf;
  const { width, height, channels } = info;
  const cellWidth = Math.floor(width / labels.length);
  await fs.mkdir(outDir, { recursive: true });

  for (let i = 0; i < labels.length; i++) {
    const x0 = i * cellWidth;
    const x1 = (i === labels.length - 1) ? width : (i + 1) * cellWidth;
    const bbox = await tightBBoxOfAlpha(data, width, height, channels, x0, 0, x1, height);
    if (!bbox) continue;
    // Add 8 px transparent padding for safety.
    const pad = 8;
    const padL = Math.min(pad, bbox.left - x0);
    const padT = Math.min(pad, bbox.top);
    const padR = Math.min(pad, x1 - (bbox.left + bbox.width));
    const padB = Math.min(pad, height - (bbox.top + bbox.height));
    const region = {
      left: bbox.left - padL,
      top: bbox.top - padT,
      width: bbox.width + padL + padR,
      height: bbox.height + padT + padB,
    };
    await sharp(file)
      .extract(region)
      .png()
      .toFile(path.join(outDir, `${labels[i]}.png`));
    console.log(labels[i].padEnd(28), `${region.width}x${region.height}`);
  }
}

// 1. misc-icons-row  → settings-gear, login-chip, collapse-arrow, sparkle-icon
await splitHorizontalInto(
  path.join(ROOT, '07-misc/misc-icons-row-clean.png'),
  ['icon-settings-gear', 'icon-login-chip', 'icon-collapse-arrow', 'icon-sparkle'],
  path.join(ROOT, '07-misc'),
);

// 2. selector-blocks-pair → selector-block-active, selector-block-inactive
await splitHorizontalInto(
  path.join(ROOT, '06-inputs/selector-blocks-pair-clean.png'),
  ['selector-block-active', 'selector-block-inactive'],
  path.join(ROOT, '06-inputs'),
);

console.log('Composite split complete.');
