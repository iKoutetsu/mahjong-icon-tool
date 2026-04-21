import { readdir } from "node:fs/promises";
import path from "node:path";

const GENERATED_DIR = path.join(process.cwd(), "generated");

interface FileInfo { name: string; url: string; timestamp: number }

export async function GET() {
  try {
    const files = await readdir(GENERATED_DIR);
    const trimmed: FileInfo[] = [];
    const cutouts: FileInfo[] = [];
    const tiles: FileInfo[] = [];
    const sheets: FileInfo[] = [];

    for (const f of files) {
      if (!f.endsWith(".png") && !f.endsWith(".jpg") && !f.endsWith(".webp")) continue;
      const tsMatch = f.match(/(\d{13})/);
      const timestamp = tsMatch ? parseInt(tsMatch[1], 10) : 0;
      const info: FileInfo = { name: f, url: `/api/generated/${f}`, timestamp };

      if (f.startsWith("trimmed-")) trimmed.push(info);
      else if (f.startsWith("cutout-")) cutouts.push(info);
      else if (f.startsWith("tile-")) tiles.push(info);
      else if (f.startsWith("imgedit_")) sheets.push(info);
    }

    const icons = trimmed.length > 0 ? trimmed : cutouts;
    icons.sort((a, b) => a.timestamp - b.timestamp);

    const sessionMap = new Map<number, { icons: FileInfo[]; tiles: FileInfo[]; sheet: FileInfo | null }>();

    for (const t of tiles) {
      const key = Math.floor(t.timestamp / 120000);
      const s = sessionMap.get(key) || { icons: [], tiles: [], sheet: null };
      s.tiles.push(t);
      sessionMap.set(key, s);
    }

    for (const ic of icons) {
      const key = Math.floor(ic.timestamp / 120000);
      const s = sessionMap.get(key) || { icons: [], tiles: [], sheet: null };
      s.icons.push(ic);
      sessionMap.set(key, s);
    }

    for (const sh of sheets) {
      const key = Math.floor(sh.timestamp / 120000);
      const s = sessionMap.get(key);
      if (s && !s.sheet) s.sheet = sh;
    }

    const sessions = Array.from(sessionMap.entries())
      .map(([, v]) => {
        const ts = Math.max(
          ...v.icons.map((i) => i.timestamp),
          ...v.tiles.map((t) => t.timestamp),
          v.sheet?.timestamp || 0,
        );
        return {
          timestamp: ts,
          imageUrl: v.sheet?.url || v.tiles[0]?.url || v.icons[0]?.url || "",
          imageUrls: v.tiles.map((t) => t.url),
          cutoutUrls: v.icons.map((i) => i.url),
        };
      })
      .filter((s) => s.imageUrls.length > 0 || s.cutoutUrls.length > 0)
      .sort((a, b) => b.timestamp - a.timestamp);

    return Response.json({ sessions });
  } catch {
    return Response.json({ sessions: [] });
  }
}
