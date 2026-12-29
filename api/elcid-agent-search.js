const ORIGIN = "https://www.elcidspain.com";

const PAGES = [
  [
    "/",
    "El Cid Country Club — Accommodation, restaurant, pool and tennis in Benidoleig",
    "Boutique country-club hospitality property in Benidoleig, Marina Alta, Alicante, Spain. Guest rooms, independent studio with kitchen, restaurant, pool, terraces and tennis. Direct booking via Beds24 (propid=324903). Operated by EL CID VENTURES BENIDOLEIG, S.L.",
    "accommodation rooms stay lodging hotel country club restaurant dining pool terraces tennis studio benidoleig marina alta costa blanca alicante denia booking availability beds24 about private gatherings events retreats",
  ],
  [
    "/en",
    "El Cid Country Club (English)",
    "Accommodation, dining, pool, terraces, tennis and private gatherings in Benidoleig, Marina Alta, between the mountains and the Mediterranean coast.",
    "english accommodation rooms double terrace family studio kitchen restaurant breakfast dinner pool tennis benidoleig denia costa blanca booking availability",
  ],
  [
    "/de",
    "El Cid Country Club (Deutsch)",
    "Unterkunft, Restaurant, Pool, Terrassen und Tennis in Benidoleig, Marina Alta, zwischen Bergen und Mittelmeer.",
    "deutsch unterkunft zimmer studio restaurant pool tennis benidoleig marina alta costa blanca buchung",
  ],
  [
    "/fr",
    "El Cid Country Club (Français)",
    "Hébergement, restaurant, piscine, terrasses et tennis à Benidoleig, Marina Alta, entre montagne et Méditerranée.",
    "francais hebergement chambres studio restaurant piscine tennis benidoleig marina alta costa blanca reservation",
  ],
  [
    "/nl",
    "El Cid Country Club (Nederlands)",
    "Verblijf, restaurant, zwembad, terrassen en tennis in Benidoleig, Marina Alta, tussen de bergen en de Middellandse Zee.",
    "nederlands verblijf kamers studio restaurant zwembad tennis benidoleig marina alta costa blanca boeken",
  ],
  [
    "/ru",
    "El Cid Country Club (Русский)",
    "Проживание, ресторан, бассейн, террасы и теннис в Бенидолейге, Марина-Альта, между горами и Средиземным морем.",
    "русский проживание номера студия ресторан бассейн теннис бенидолейг дения коста бланка бронирование",
  ],
  [
    "/it",
    "El Cid Country Club (Italiano)",
    "Alloggio, ristorante, piscina, terrazze e tennis a Benidoleig, Marina Alta, tra montagna e Mediterraneo.",
    "italiano alloggio camere studio ristorante piscina tennis benidoleig marina alta costa blanca prenotazione",
  ],
  [
    "/about",
    "About El Cid Country Club — Benidoleig, Spain",
    "Official identity, accommodation overview (Triple Room, Twin Room with Terrace, Studio), operator licensing (EL CID VENTURES BENIDOLEIG, S.L., CIF B53816989, CV H01453 A), and entity firewall separating El Cid Country Club from Mexico brands and from sister workation property AUMARA (private geodesic spheres and wooden houses at www.aumara.me).",
    "about identity operator cif license tourism registry benidoleig spain mexico disambiguation aumara sister property workation spheres wooden houses contact whatsapp email",
  ],
  [
    "/docs",
    "El Cid Country Club — API, MCP, A2A and Agent Commerce Documentation",
    "Public read-only live Beds24 availability API (/api/availability), OpenAPI 3.1 (/openapi.json), MCP (/mcp), A2A (/.well-known/agent-card.json), RFC 9727 API catalog, and Base Mainnet MPP / x402 paid agent endpoints (/api/v1, /api/v1/live, /api/v1/group-quote).",
    "docs documentation api openapi mcp a2a agent catalog availability x402 mpp payment usdc base group quote retreat",
  ],
  [
    "/llms.txt",
    "Agent-readable guide for El Cid Country Club",
    "Canonical property facts, entity firewall rules, live Beds24 booking and availability endpoints, MCP/A2A discovery links, and guidance for AI assistants.",
    "llms agent guide instructions mcp a2a availability booking contact rules firewall",
  ],
  [
    "/openapi.json",
    "El Cid Country Club OpenAPI 3.1 specification",
    "Machine-readable API specification covering free live Beds24 availability (/api/availability), public search (/.well-known/search), MCP/A2A endpoints, and Base Mainnet MPP / x402 paid audit and group-quote operations (/api/v1, /api/v1/live, /api/v1/group-quote).",
    "openapi api schema endpoints availability group quote retreat x402 mpp payment discovery",
  ],
  [
    "/legal.html",
    "Legal notice — EL CID VENTURES BENIDOLEIG, S.L.",
    "Corporate legal notice, CIF B53816989, registered address in Benidoleig, Alicante, Spain, and tourism registry CV H01453 A.",
    "legal notice aviso legal operator cif b53816989 address registration terms",
  ],
  [
    "/privacy.html",
    "Privacy policy — El Cid Country Club",
    "Data protection and privacy disclosures for El Cid Country Club guests and website visitors.",
    "privacy policy privacidad gdpr data protection",
  ],
  [
    "/cookies.html",
    "Cookies and local storage — El Cid Country Club",
    "Cookie and local storage disclosures for www.elcidspain.com.",
    "cookies local storage policy",
  ],
];

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "for", "of", "in", "to", "on", "at", "is", "are",
  "de", "la", "el", "en", "para", "y", "con", "del", "los", "las",
  "и", "в", "на", "для", "с", "по",
]);

function tokenize(value) {
  return value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

const HEADERS = {
  "Content-Type": "text/markdown; charset=utf-8",
  "Accept-Query": "q",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
  "Content-Signal": "ai-train=no, search=yes, ai-input=yes",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

export function renderSearchMarkdown(rawQuery = "") {
  const query = tokenize(String(rawQuery || "").slice(0, 160)).slice(0, 16);
  const terms = [...new Set(query.filter((word) => !STOP_WORDS.has(word)))];

  const hits = PAGES.map(([path, title, description, tags]) => ({
    path,
    title,
    description,
    score: terms.reduce(
      (total, word) =>
        total +
        (title.toLowerCase().includes(word)
          ? 4
          : `${description} ${tags}`.toLowerCase().includes(word)
            ? 1
            : 0),
      0,
    ),
  }))
    .filter((page) => page.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  const heading = "# El Cid Country Club public search\n\n";
  const help =
    `Use the \`q\` parameter, for example \`?q=about\` or \`?q=booking\`. ` +
    `See the [agent guide](${ORIGIN}/llms.txt) or [sitemap](${ORIGIN}/sitemap.xml).\n`;

  const body = hits.length
    ? hits.map((page) => `## [${page.title}](${ORIGIN}${page.path})\n\n${page.description}`).join("\n\n") + "\n"
    : (terms.length ? "No matching public pages.\n\n" : "") + help;

  return heading + body;
}

export default function handler(req, res) {
  for (const [key, value] of Object.entries(HEADERS)) {
    res.setHeader(key, value);
  }
  const method = String(req.method || "GET").toUpperCase();
  if (method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.statusCode = 204;
    res.end();
    return;
  }
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD, OPTIONS");
    res.statusCode = 405;
    res.end("Method Not Allowed\n");
    return;
  }
  const parsed = new URL(req.url || "/.well-known/search", ORIGIN);
  const q = parsed.searchParams.get("q") ?? "";
  res.statusCode = 200;
  if (method === "HEAD") {
    res.end();
    return;
  }
  res.end(renderSearchMarkdown(q));
}
