/**
 * CoinGecko API & Onchain Solana Data Client for SolCheck Blink & Pay.
 * Supports Pro/Analyst key (COINGECKO_API_KEY), Demo key (COINGECKO_DEMO_API_KEY),
 * and seamless public fallback so judges can run locally immediately.
 */

const PRO_BASE = "https://pro-api.coingecko.com/api/v3";
const PUBLIC_BASE = "https://api.coingecko.com/api/v3";
const GECKOTERMINAL_BASE = "https://api.geckoterminal.com/api/v2";

export const COINGECKO_ATTRIBUTION = {
  label: "Data powered by CoinGecko API",
  url: "https://www.coingecko.com/en/api",
};

const cache = new Map();

function getCached(key) {
  const hit = cache.get(key);
  if (hit && Date.now() < hit.expiresAt) return hit.value;
  cache.delete(key);
  return null;
}

function setCached(key, value, ttlMs = 30_000) {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function getTier() {
  if (process.env.COINGECKO_API_KEY) return "analyst-pro";
  if (process.env.COINGECKO_DEMO_API_KEY) return "demo";
  return "public";
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, {
    headers: {
      accept: "application/json",
      "user-agent": "SolCheckBlink/1.0 (+https://github.com/Otniel959/solcheck-blink-coingecko)",
      ...headers,
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`CoinGecko HTTP ${res.status}: ${body.slice(0, 160)}`);
  }
  return res.json();
}

async function fetchOnchain(path) {
  const proKey = process.env.COINGECKO_API_KEY;
  if (proKey) {
    return fetchJson(`${PRO_BASE}/onchain${path}`, { "x-cg-pro-api-key": proKey });
  }
  return fetchJson(`${GECKOTERMINAL_BASE}${path}`);
}

export async function fetchFiatTable(vsCurrencies = "usd,mxn,eur,gbp,brl,cad,aud,php,ngn,jpy") {
  const key = `fiat:${vsCurrencies}`;
  const hit = getCached(key);
  if (hit) return hit;

  const qs = `ids=solana,usd-coin,bonk,jupiter-exchange-solana&vs_currencies=${encodeURIComponent(vsCurrencies)}&include_24hr_change=true`;
  const proKey = process.env.COINGECKO_API_KEY;
  const demoKey = process.env.COINGECKO_DEMO_API_KEY;
  const data = proKey
    ? await fetchJson(`${PRO_BASE}/simple/price?${qs}`, { "x-cg-pro-api-key": proKey })
    : await fetchJson(`${PUBLIC_BASE}/simple/price?${qs}`, demoKey ? { "x-cg-demo-api-key": demoKey } : {});

  setCached(key, data, 30_000);
  return data;
}

export async function fetchSolanaToken(mint) {
  const key = `tok:${mint}`;
  const hit = getCached(key);
  if (hit) return hit;

  const raw = await fetchOnchain(`/networks/solana/tokens/${encodeURIComponent(mint)}?include=top_pools`);
  const a = raw?.data?.attributes ?? {};
  const topPoolRaw = Array.isArray(raw?.included) ? raw.included[0] : null;
  const pa = topPoolRaw?.attributes ?? {};

  const out = {
    mint,
    name: a.name ?? "Unknown Token",
    symbol: a.symbol ?? "???",
    imageUrl: a.image_url ?? null,
    decimals: a.decimals ?? null,
    priceUsd: Number(a.price_usd ?? 0),
    fdvUsd: Number(a.fdv_usd ?? 0),
    marketCapUsd: Number(a.market_cap_usd ?? 0),
    totalReserveUsd: Number(a.total_reserve_in_usd ?? 0),
    volume24hUsd: Number(a.volume_usd?.h24 ?? 0),
    priceChange24h: Number(pa.price_change_percentage?.h24 ?? 0),
    topPool: topPoolRaw
      ? {
          address: pa.address,
          name: pa.name,
          dex: topPoolRaw.relationships?.dex?.data?.id ?? "solana-dex",
          reserveUsd: Number(pa.reserve_in_usd ?? 0),
          volume24hUsd: Number(pa.volume_usd?.h24 ?? 0),
          poolCreatedAt: pa.pool_created_at ?? null,
          buys24h: Number(pa.transactions?.h24?.buys ?? 0),
          sells24h: Number(pa.transactions?.h24?.sells ?? 0),
          buyers24h: Number(pa.transactions?.h24?.buyers ?? 0),
          sellers24h: Number(pa.transactions?.h24?.sellers ?? 0),
        }
      : null,
  };

  setCached(key, out, 25_000);
  return out;
}

export async function fetchTrendingPools(limit = 8) {
  const key = `trend:${limit}`;
  const hit = getCached(key);
  if (hit) return hit;

  const raw = await fetchOnchain("/networks/solana/trending_pools?page=1");
  const pools = (raw?.data ?? []).slice(0, limit).map((item) => {
    const a = item.attributes ?? {};
    const baseId = item.relationships?.base_token?.data?.id ?? "";
    const mint = baseId.startsWith("solana_") ? baseId.slice(7) : baseId;
    return {
      mint,
      name: a.name,
      poolAddress: a.address,
      priceUsd: Number(a.base_token_price_usd ?? 0),
      reserveUsd: Number(a.reserve_in_usd ?? 0),
      volume24hUsd: Number(a.volume_usd?.h24 ?? 0),
      priceChange24h: Number(a.price_change_percentage?.h24 ?? 0),
      buys24h: Number(a.transactions?.h24?.buys ?? 0),
      sells24h: Number(a.transactions?.h24?.sells ?? 0),
      poolCreatedAt: a.pool_created_at ?? null,
    };
  });

  setCached(key, pools, 30_000);
  return pools;
}

export async function fetchMultiTokenPrices(mints) {
  if (!mints.length) return {};
  const unique = [...new Set(mints)].slice(0, 30);
  const key = `multi:${unique.sort().join(",")}`;
  const hit = getCached(key);
  if (hit) return hit;

  const raw = await fetchOnchain(`/simple/networks/solana/token_price/${unique.join(",")}`);
  const prices = raw?.data?.attributes?.token_prices ?? {};
  const out = {};
  for (const [k, v] of Object.entries(prices)) {
    out[k] = Number(v);
  }
  setCached(key, out, 25_000);
  return out;
}
