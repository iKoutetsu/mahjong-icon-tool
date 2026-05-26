// 把节日主页设计文档的所有截图按顺序拼成一张垂直长图
// 输出: docs/festival-home-design-doc.png
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const ASSETS_DIR = "C:/Users/EDY/.cursor/projects/c-Users-EDY-mahjong-icon-tool/assets";

const PREFIX = "c__Users_EDY_AppData_Roaming_Cursor_User_workspaceStorage_empty-window_images_image-";
const UUIDS = [
  "8e704ac4-1953-45d8-aea8-e1d17f83dc44",
  "d47352a3-385d-44d7-8174-cff0cfdea4c7",
  "b1b6f8ae-4c46-464d-9232-965b0792ed48",
  "f5bd6347-2ace-46d0-95da-86cdabbcac9c",
  "12758c8b-d52c-4d3e-8c10-e140f11e338a",
  "b26ce846-2dad-4ec2-beec-fc629c2249c8",
  "bc860390-9c2c-4feb-852e-4d3ecf22612a",
  "a4391522-fe86-4241-bcc7-5c7c4caabb2b",
  "fc2025f8-b7d3-48ab-af37-6032d6f8b3ac",
  "e4cb176e-f345-475e-b943-40c3da82bd46",
  "2fb1c3a7-ee14-4cd2-bdd3-5e646e5207b1",
  "e3fef39a-f4e0-4c6b-8e9b-da22943ce563",
  "82877dd8-b2c1-4263-a1ba-61ca993af64d",
  "102be8f6-bb48-493a-8b7f-b99bdcc3bc4b",
  "bc2f2009-fbed-42d5-938d-ce5d07ea1885",
  "7d05885a-76f7-49f0-ae03-b40a61034f2f",
  "9322cc6d-6b82-4bba-b308-ea643d425d9b",
  "60bb5206-d265-402c-9878-2927d823c463",
  "d727e105-1287-46c5-9c91-77efa9b83490",
  "0359451b-2853-4179-801b-083cc8fd06c6",
  "41948bd6-c923-4eb6-9ceb-e05f2f0960fd",
  "e86b375d-9096-466f-ad4d-0deb5fa1fe89",
  "01c10475-92b8-495c-8b7c-9d10d98330a3",
  "3e89691d-d407-4072-a83f-248a32270e04",
  "9e8de7ac-6721-4a64-91fb-84645d40fdbc",
  "d957ab83-e173-405e-a124-de23f4988ca3",
  "a4a4c802-8922-4b62-8898-8e03b63dee69",
  "fcbb6611-ce64-4894-a6c7-e7d989022cf5",
  "0c134621-dd25-445d-8c77-d64e608db8d8",
  "4360787a-a4af-4d23-9b83-29268f8da6a0",
  "17c57351-470d-412e-898a-ec3489cdb7ad",
  "b31cd800-a58c-4643-b557-0cb8a447d5ca",
  "85666fc5-9c53-4507-9d31-34a2be15a44f",
  "bac62cb8-ef59-4709-af1b-c5c2cfaee0b9",
  "d2a40e44-183c-4dad-b838-6d0576c8e415",
  "7ff45ab4-64c7-4588-96d1-229b1a2250bf",
  "0f30fbdf-58ed-4594-b5f7-b159adebd9fb",
];
const FILES = UUIDS.map((u) => `${PREFIX}${u}.png`);

const OUT_DIR = path.resolve("docs");
const OUT = path.join(OUT_DIR, "festival-home-design-doc.png");

const t0 = Date.now();
await mkdir(OUT_DIR, { recursive: true });

const inputs = FILES.map((f) => path.join(ASSETS_DIR, f));
const metas = await Promise.all(inputs.map((p) => sharp(p).metadata()));

const TARGET_W = Math.max(...metas.map((m) => m.width));
console.log(`目标宽度: ${TARGET_W}px, 张数: ${inputs.length}`);

const resized = await Promise.all(
  inputs.map(async (p, i) => {
    const m = metas[i];
    const newH = Math.round((m.height * TARGET_W) / m.width);
    const buf = await sharp(p).resize(TARGET_W, newH).png().toBuffer();
    return { buf, height: newH, idx: i + 1 };
  }),
);

const totalH = resized.reduce((s, r) => s + r.height, 0);
console.log(`合并后总高度: ${totalH}px`);

let y = 0;
const composites = resized.map((r) => {
  const top = y;
  y += r.height;
  return { input: r.buf, top, left: 0 };
});

await sharp({
  create: {
    width: TARGET_W,
    height: totalH,
    channels: 3,
    background: { r: 255, g: 255, b: 255 },
  },
})
  .composite(composites)
  .png({ compressionLevel: 9 })
  .toFile(OUT);

const ms = Date.now() - t0;
console.log(`✓ 输出: ${OUT} (${(ms / 1000).toFixed(1)}s)`);
