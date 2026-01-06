type GameItem = {
  id: string;
  name: string;
  url: string;
  provider?: string;
};

type GameCatalogResult = {
  items: GameItem[];
  fetchedAt: string;
  source: string;
};

function normalizeNameFromUrl(url: string) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    const last = parts.at(-1) ?? "game";
    const cleaned = last.replace(/[-_]+/g, " ").replace(/\.[a-z0-9]+$/i, "");
    return cleaned.replace(/\b\w/g, (m) => m.toUpperCase());
  } catch {
    return url;
  }
}

function parseSitemapXml(xml: string) {
  const locs = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1] ?? "");
  const urls = locs
    .map((s) => s.trim())
    .filter((s) => s.startsWith("http"))
    .filter((s) => s.includes("mrlunacasino.com"));

  const gameLike = urls.filter((u) => /\/(game|games|slots|casino)\b/i.test(u));
  const pick = (gameLike.length > 0 ? gameLike : urls).slice(0, 800);

  const items: GameItem[] = [];
  for (const u of pick) {
    items.push({
      id: u,
      name: normalizeNameFromUrl(u),
      url: u
    });
  }
  return items;
}

function parseJsonCatalog(data: unknown, baseUrl: string): GameItem[] {
  if (Array.isArray(data)) {
    const items: GameItem[] = [];
    for (const entry of data) {
      if (!entry || typeof entry !== "object") continue;
      const e: any = entry;
      const nameRaw = e.name ?? e.title ?? e.gameName ?? e.label;
      const slug = e.slug ?? e.gameSlug ?? e.code ?? e.id;
      const urlRaw = e.url ?? e.launchUrl ?? e.href;

      const name = typeof nameRaw === "string" && nameRaw.trim() !== "" ? nameRaw.trim() : undefined;
      const url =
        typeof urlRaw === "string" && urlRaw.startsWith("http")
          ? urlRaw
          : typeof slug === "string" && slug.trim() !== ""
            ? new URL(slug.startsWith("/") ? slug : `/games/${slug}`, baseUrl).toString()
            : undefined;

      if (!name || !url) continue;
      items.push({
        id: `${url}`,
        name,
        url,
        provider: typeof e.provider === "string" ? e.provider : undefined
      });
    }
    return items;
  }
  if (data && typeof data === "object") {
    const anyData: any = data;
    const candidates = [anyData.games, anyData.items, anyData.data, anyData.results];
    for (const c of candidates) {
      const parsed = parseJsonCatalog(c, baseUrl);
      if (parsed.length > 0) return parsed;
    }
  }
  return [];
}

async function tryFetchJson(url: string) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) return null;
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return null;
  return (await res.json()) as unknown;
}

export async function fetchMrLunaCasinoGames(): Promise<GameCatalogResult> {
  const base = "https://mrlunacasino.com";
  const fetchedAt = new Date().toISOString();

  const robots = await fetch(`${base}/robots.txt`).catch(() => null);
  if (robots?.ok) {
    const txt = await robots.text();
    const sitemapLine = txt
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => /^sitemap:/i.test(l));
    const sitemapUrl = sitemapLine ? sitemapLine.split(/\s+/).at(1) : null;
    if (sitemapUrl && sitemapUrl.startsWith("http")) {
      const sm = await fetch(sitemapUrl).catch(() => null);
      if (sm?.ok) {
        const xml = await sm.text();
        const items = parseSitemapXml(xml);
        if (items.length > 0) return { items, fetchedAt, source: "robots+sitemap" };
      }
    }
  }

  const sitemap = await fetch(`${base}/sitemap.xml`).catch(() => null);
  if (sitemap?.ok) {
    const xml = await sitemap.text();
    const items = parseSitemapXml(xml);
    if (items.length > 0) return { items, fetchedAt, source: "sitemap.xml" };
  }

  const jsonCandidates = [
    `${base}/api/games`,
    `${base}/api/v1/games`,
    `${base}/api/game`,
    `${base}/games.json`,
    `${base}/api/catalog`,
    `${base}/api/v1/catalog`
  ];

  for (const url of jsonCandidates) {
    const data = await tryFetchJson(url).catch(() => null);
    if (!data) continue;
    const items = parseJsonCatalog(data, base);
    if (items.length > 0) return { items, fetchedAt, source: url };
  }

  return { items: [], fetchedAt, source: "none" };
}

