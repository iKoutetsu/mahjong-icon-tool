import sharp from 'sharp';
import path from 'node:path';

// Morphological "open" on the alpha channel: remove isolated opaque speckles
// that survived background removal. Runs alpha erode (3x3 min) twice, then
// alpha dilate (3x3 max) twice — net effect: small (<~5px) isolated clusters
// vanish, while larger coherent content regains its original silhouette.

async function despeckle(file, iterations = 2) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const N = width * height;
  let alpha = new Uint8Array(N);
  for (let p = 0; p < N; p++) alpha[p] = data[p * channels + 3];

  const apply = (op) => {
    const next = new Uint8Array(N);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let v = op === 'min' ? 255 : 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const a = alpha[ny * width + nx];
            v = op === 'min' ? Math.min(v, a) : Math.max(v, a);
          }
        }
        next[y * width + x] = v;
      }
    }
    alpha = next;
  };

  for (let i = 0; i < iterations; i++) apply('min');
  for (let i = 0; i < iterations; i++) apply('max');

  const out = Buffer.from(data);
  for (let p = 0; p < N; p++) out[p * channels + 3] = Math.min(data[p * channels + 3], alpha[p]);

  await sharp(out, { raw: { width, height, channels } })
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 })
    .png()
    .toFile(file);
  console.log('despeckled', path.basename(file));
}

const targets = [
  'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit/06-inputs/selector-blocks-pair-clean.png',
  'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit/06-inputs/selector-block-active.png',
  'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit/06-inputs/selector-block-inactive.png',
  'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit/06-inputs/upload-dropzone-clean.png',
  'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit/03-panels/panel-module-main-clean.png',
  'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit/05-buttons/btn-primary-green-clean.png',
  'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit/05-buttons/btn-green-small-clean.png',
  'C:/Users/lexin1111/Desktop/vita-mahjong-ui-kit/05-buttons/btn-circle-orange-clean.png',
];

for (const t of targets) {
  try { await despeckle(t); }
  catch (e) { console.error('FAIL', t, e.message); }
}
console.log('Despeckle complete.');
