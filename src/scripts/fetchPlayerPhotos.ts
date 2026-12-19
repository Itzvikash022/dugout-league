import fs from "fs";
import path from "path";
import sharp from "sharp";
import { parseAndVerifySquads } from "./seedSquads";

const OUT_DIR = path.resolve("public/players");
const USER_AGENT = "DugoutLeagueLocalAssetFetcher/1.0 (https://github.com/Itzvikash022/dugout-league)";
const DELAY_MS = 250;

function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function findWikipediaPortrait(playerName: string): Promise<{ url: string; title: string } | null> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `${playerName} cricketer`,
    gsrlimit: "3",
    prop: "pageimages",
    piprop: "thumbnail|original",
    pithumbsize: "500",
  });
  try {
    const resp = await fetch(`https://en.wikipedia.org/w/api.php?${params.toString()}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            index?: number;
            thumbnail?: { source?: string };
            original?: { source?: string };
          }
        >;
      };
    };
    const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    const nameTokens = playerName.toLowerCase().split(/\s+/).filter((t) => t.length > 2);
    for (const page of pages) {
      const titleLow = (page.title ?? "").toLowerCase();
      if (!nameTokens.every((t) => titleLow.includes(t))) continue;
      const src = page.thumbnail?.source ?? page.original?.source;
      if (src && !/\.svg($|\?)/i.test(src)) {
        return { url: src, title: `wiki:${page.title}` };
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function findWikimediaImage(playerName: string, team: string): Promise<{ url: string; title: string } | null> {
  // Primary: Wikipedia article lead image (highest portrait accuracy)
  const wiki = await findWikipediaPortrait(playerName);
  if (wiki) return wiki;

  const queries = [
    `${playerName} cricketer`,
    `${playerName} ${team} IPL`,
    `${playerName} IPL`,
  ];

  for (const q of queries) {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      generator: "search",
      gsrnamespace: "6",
      gsrsearch: q,
      gsrlimit: "5",
      prop: "imageinfo",
      iiprop: "url|mime|size",
    });

    try {
      const resp = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(12_000),
      });
      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{ url?: string; mime?: string; width?: number; height?: number }>;
            }
          >;
        };
      };
      const pages = Object.values(data.query?.pages ?? {});
      const candidates: Array<{ score: number; url: string; title: string }> = [];

      for (const page of pages) {
        const title = page.title ?? "";
        const info = page.imageinfo?.[0];
        if (!info?.url || !info.mime) continue;
        if (!["image/jpeg", "image/png", "image/webp"].includes(info.mime)) continue;
        if ((info.width ?? 0) < 120 || (info.height ?? 0) < 120) continue;

        let score = 0;
        const low = title.toLowerCase();
        const nameParts = playerName.toLowerCase().split(/\s+/).filter((p) => p.length > 2);
        if (nameParts.every((p) => low.includes(p))) score += 4;
        if (/portrait|headshot|crop|ipl|cricket/.test(low)) score += 2;
        if (/logo|flag|stadium|trophy|scorecard|ground|jersey|map|chart/.test(low)) score -= 5;
        if (score >= 1) {
          candidates.push({ score, url: info.url, title });
        }
      }

      if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        return { url: candidates[0].url, title: candidates[0].title };
      }
    } catch {
      continue;
    }
  }
  return null;
}

async function downloadAsWebp(url: string, dest: string): Promise<boolean> {
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(20_000),
    });
    if (!resp.ok) return false;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 2048) return false;
    await sharp(buf)
      .resize({ width: 420, height: 320, fit: "cover", position: "top" })
      .webp({ quality: 78 })
      .toFile(dest);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const mdPath = path.resolve("data/ipl_2027_squads.md");
  const { rows } = parseAndVerifySquads(fs.readFileSync(mdPath, "utf8"));
  const teamArg = process.argv.find((a) => a.startsWith("--team="))?.split("=")[1]?.toUpperCase();
  const limitArg = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? 0);

  let selected = teamArg ? rows.filter((r) => r.franchise === teamArg) : rows;
  if (limitArg > 0) selected = selected.slice(0, limitArg);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  let ok = 0;
  let skipped = 0;
  let missed = 0;

  for (const r of selected) {
    const slug = slugify(r.name);
    const dest = path.join(OUT_DIR, `${slug}.webp`);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) {
      skipped += 1;
      continue;
    }
    const found = await findWikimediaImage(r.name, r.franchise);
    if (found && (await downloadAsWebp(found.url, dest))) {
      console.log(`[OK]   ${r.franchise} - ${r.name} <- ${found.title}`);
      ok += 1;
    } else {
      console.log(`[MISS] ${r.franchise} - ${r.name}`);
      missed += 1;
    }
    await sleep(DELAY_MS);
  }

  console.log(`\nDone. Downloaded: ${ok}, Skipped: ${skipped}, Missing: ${missed}, Total: ${selected.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
