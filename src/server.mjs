import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import QRCode from "qrcode";
import {
  COINGECKO_ATTRIBUTION,
  fetchFiatTable,
  fetchMultiTokenPrices,
  fetchSolanaToken,
  fetchTrendingPools,
  getTier,
} from "./coingecko.mjs";
import {
  buildSolTransferTransaction,
  fetchWalletHoldings,
  inspectTokenOnchain,
  isValidPubkey,
} from "./solana.mjs";
import { buildConsumerVerdict } from "./verdict.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const SOL_MINT = "So11111111111111111111111111111111111111112";

const ACTION_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
  "access-control-allow-headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding",
  "x-action-version": "2.1.3",
  "x-blockchain-ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    ...ACTION_HEADERS,
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

async function readBodyJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

export async function handleRequest(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, ACTION_HEADERS);
    res.end();
    return;
  }

  const origin = `http://${req.headers.host || "localhost:3000"}`;
  const url = new URL(req.url, origin);
  const p = url.pathname;

  try {
    // Spec-compliant Solana Actions registry file
    if (p === "/actions.json") {
      return sendJson(res, 200, {
        rules: [
          { pathPattern: "/pay/*", apiPath: "/api/actions/pay" },
          { pathPattern: "/check/*", apiPath: "/api/actions/check/*" },
          { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" },
        ],
      });
    }

    if (p === "/api/health") {
      return sendJson(res, 200, {
        app: "SolCheck Blink & Pay",
        status: "ok",
        coingeckoTier: getTier(),
        attribution: COINGECKO_ATTRIBUTION,
      });
    }

    if (p === "/api/trending") {
      const [pools, fiatTable] = await Promise.all([fetchTrendingPools(8), fetchFiatTable()]);
      return sendJson(res, 200, {
        pools,
        fiatRates: fiatTable,
        attribution: COINGECKO_ATTRIBUTION,
      });
    }

    // Plain-English Token Safety Check
    const checkMatch = p.match(/^\/api\/check\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (checkMatch) {
      const mint = checkMatch[1];
      const fiat = (url.searchParams.get("fiat") || "usd").toLowerCase();
      if (!isValidPubkey(mint)) return sendJson(res, 400, { error: "Invalid Solana token address." });

      const [token, onchain, fiatTable] = await Promise.all([
        fetchSolanaToken(mint),
        inspectTokenOnchain(mint).catch(() => null),
        fetchFiatTable(`usd,${fiat}`),
      ]);

      const fiatPerUsd = fiat === "usd" ? 1 : Number(fiatTable?.["usd-coin"]?.[fiat] ?? 1);
      const verdict = buildConsumerVerdict({ token, onchain });

      return sendJson(res, 200, {
        mint,
        fiat: fiat.toUpperCase(),
        fiatPerUsd,
        token: {
          ...token,
          priceFiat: token.priceUsd * fiatPerUsd,
        },
        onchain,
        verdict,
        blinkUrl: `${origin}/api/actions/check/${mint}`,
        attribution: COINGECKO_ATTRIBUTION,
        checkedAt: new Date().toISOString(),
      });
    }

    // Pay with Any Token in Local Fiat (Checkout Quote + Solana Pay QR + Blink)
    if (p === "/api/checkout/quote") {
      const fiat = (url.searchParams.get("fiat") || "mxn").toLowerCase();
      const amount = Number(url.searchParams.get("amount") || 0);
      const mint = url.searchParams.get("mint") || SOL_MINT;
      const recipient = url.searchParams.get("recipient") || "";
      const memo = url.searchParams.get("memo") || "SolCheck Checkout";

      if (!Number.isFinite(amount) || amount <= 0) {
        return sendJson(res, 400, { error: "Enter a positive fiat amount." });
      }
      if (!isValidPubkey(mint)) return sendJson(res, 400, { error: "Invalid payment token address." });
      if (recipient && !isValidPubkey(recipient)) {
        return sendJson(res, 400, { error: "Invalid merchant Solana wallet address." });
      }

      const [fiatTable, tokenData] = await Promise.all([
        fetchFiatTable(`usd,${fiat}`),
        mint === SOL_MINT ? Promise.resolve(null) : fetchSolanaToken(mint),
      ]);

      const fiatPerUsd = fiat === "usd" ? 1 : Number(fiatTable?.["usd-coin"]?.[fiat] ?? 1);
      const amountUsd = amount / fiatPerUsd;
      const tokenPriceUsd =
        mint === SOL_MINT ? Number(fiatTable?.solana?.usd ?? 0) : Number(tokenData?.priceUsd ?? 0);
      const symbol = mint === SOL_MINT ? "SOL" : tokenData?.symbol ?? "TOKEN";
      const liquidityUsd = mint === SOL_MINT ? 500_000_000 : Number(tokenData?.totalReserveUsd ?? 0);

      if (tokenPriceUsd <= 0) return sendJson(res, 422, { error: "CoinGecko price unavailable for token." });

      const tokenAmount = amountUsd / tokenPriceUsd;
      const liquiditySafe = liquidityUsd >= Math.max(25_000, amountUsd * 15);
      const targetWallet = recipient || "Ho5vmods3ZvjAegHJ8mZTnDa1zbp2Rw4HDNy8Ni2bjfU";
      const solanaPayUri =
        mint === SOL_MINT
          ? `solana:${targetWallet}?amount=${tokenAmount.toFixed(6)}&label=${encodeURIComponent(memo)}&message=${encodeURIComponent(`${amount} ${fiat.toUpperCase()} quoted via CoinGecko`)}`
          : `solana:${targetWallet}?amount=${tokenAmount.toFixed(6)}&spl-token=${mint}&label=${encodeURIComponent(memo)}&message=${encodeURIComponent(`${amount} ${fiat.toUpperCase()} quoted via CoinGecko`)}`;

      const qrDataUrl = await QRCode.toDataURL(solanaPayUri, { width: 260, margin: 1 });
      const blinkUrl = `${origin}/api/actions/pay?recipient=${encodeURIComponent(targetWallet)}&fiat=${fiat.toUpperCase()}&amount=${amount}&label=${encodeURIComponent(memo)}`;

      return sendJson(res, 200, {
        fiat: fiat.toUpperCase(),
        fiatAmount: amount,
        amountUsd: Number(amountUsd.toFixed(2)),
        fiatPerUsd,
        mint,
        symbol,
        tokenPriceUsd,
        tokenAmount: Number(tokenAmount.toFixed(6)),
        liquidityUsd,
        liquiditySafe,
        recipient: targetWallet,
        solanaPayUri,
        qrDataUrl,
        blinkUrl,
        attribution: COINGECKO_ATTRIBUTION,
      });
    }

    // Plain-English Wallet Digest
    const walletMatch = p.match(/^\/api\/wallet\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (walletMatch) {
      const address = walletMatch[1];
      const fiat = (url.searchParams.get("fiat") || "usd").toLowerCase();
      if (!isValidPubkey(address)) return sendJson(res, 400, { error: "Invalid Solana wallet address." });

      const [wallet, fiatTable] = await Promise.all([
        fetchWalletHoldings(address),
        fetchFiatTable(`usd,${fiat}`),
      ]);

      const prices = await fetchMultiTokenPrices(wallet.holdings.map((h) => h.mint)).catch(() => ({}));
      const solUsd = Number(fiatTable?.solana?.usd ?? 0);
      const solChange24h = Number(fiatTable?.solana?.usd_24h_change ?? 0);
      const fiatPerUsd = fiat === "usd" ? 1 : Number(fiatTable?.["usd-coin"]?.[fiat] ?? 1);

      const solValueUsd = wallet.solBalance * solUsd;
      const tokens = wallet.holdings
        .map((h) => {
          const priceUsd = Number(prices[h.mint] ?? 0);
          return { ...h, priceUsd, valueUsd: h.uiAmount * priceUsd, valueFiat: h.uiAmount * priceUsd * fiatPerUsd };
        })
        .sort((a, b) => b.valueUsd - a.valueUsd);

      const totalUsd = solValueUsd + tokens.reduce((s, t) => s + t.valueUsd, 0);
      const totalFiat = totalUsd * fiatPerUsd;
      const digestSentence =
        totalUsd > 0
          ? `Your wallet holds ${wallet.solBalance.toFixed(4)} SOL plus ${tokens.length} SPL token(s), worth ${totalFiat.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${fiat.toUpperCase()} ($${totalUsd.toFixed(2)} USD). SOL moved ${solChange24h >= 0 ? "+" : ""}${solChange24h.toFixed(2)}% in the last 24 hours.`
          : `This wallet currently holds 0 SOL and ${tokens.length} token account(s) on Solana mainnet.`;

      return sendJson(res, 200, {
        address,
        fiat: fiat.toUpperCase(),
        fiatPerUsd,
        solBalance: wallet.solBalance,
        solPriceUsd: solUsd,
        solChange24h,
        solValueUsd: Number(solValueUsd.toFixed(2)),
        totalUsd: Number(totalUsd.toFixed(2)),
        totalFiat: Number(totalFiat.toFixed(2)),
        digestSentence,
        tokens: tokens.slice(0, 15),
        attribution: COINGECKO_ATTRIBUTION,
      });
    }

    // Solana Action / Blink: Pre-Swap Token Safety Card
    const actionCheckMatch = p.match(/^\/api\/actions\/check\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (actionCheckMatch) {
      const mint = actionCheckMatch[1];
      if (!isValidPubkey(mint)) return sendJson(res, 400, { error: "Invalid token mint." });

      if (req.method === "GET") {
        const [token, onchain] = await Promise.all([
          fetchSolanaToken(mint),
          inspectTokenOnchain(mint).catch(() => null),
        ]);
        const verdict = buildConsumerVerdict({ token, onchain });
        return sendJson(res, 200, {
          type: "action",
          icon: `${origin}/icon.svg`,
          title: `SolCheck: ${token.symbol} — ${verdict.score}/100 (${verdict.status})`,
          description: `${verdict.headline}. Price: $${token.priceUsd.toFixed(6)} | Liquidity: $${Math.round(token.totalReserveUsd).toLocaleString()} | ${verdict.plainEnglish} (Data powered by CoinGecko API)`,
          label: "Verify & Tip 0.001 SOL",
          links: {
            actions: [
              {
                label: `Safety Score ${verdict.score}/100 — Send 0.001 SOL Tip`,
                href: `${origin}/api/actions/check/${mint}?amount=0.001`,
              },
            ],
          },
        });
      }

      if (req.method === "POST") {
        const body = await readBodyJson(req);
        if (!body?.account || !isValidPubkey(body.account)) {
          return sendJson(res, 400, { error: "Missing valid payer account pubkey." });
        }
        const amount = Number(url.searchParams.get("amount") || 0.001);
        const cluster = url.searchParams.get("cluster") === "devnet" ? "devnet" : "mainnet-beta";
        const transaction = await buildSolTransferTransaction({
          payer: body.account,
          recipient: "Ho5vmods3ZvjAegHJ8mZTnDa1zbp2Rw4HDNy8Ni2bjfU",
          solAmount: amount,
          cluster,
        });
        return sendJson(res, 200, {
          transaction,
          message: `Verified token ${mint} via SolCheck (Data powered by CoinGecko API).`,
        });
      }
    }

    // Solana Action / Blink: Local Fiat Checkout
    if (p === "/api/actions/pay") {
      const recipient = url.searchParams.get("recipient") || "Ho5vmods3ZvjAegHJ8mZTnDa1zbp2Rw4HDNy8Ni2bjfU";
      const fiat = (url.searchParams.get("fiat") || "MXN").toLowerCase();
      const amount = Number(url.searchParams.get("amount") || 250);
      const label = url.searchParams.get("label") || "SolCheck Merchant";

      const fiatTable = await fetchFiatTable(`usd,${fiat}`);
      const fiatPerUsd = fiat === "usd" ? 1 : Number(fiatTable?.["usd-coin"]?.[fiat] ?? 1);
      const solUsd = Number(fiatTable?.solana?.usd ?? 100);
      const solAmount = amount / fiatPerUsd / solUsd;

      if (req.method === "GET") {
        return sendJson(res, 200, {
          type: "action",
          icon: `${origin}/icon.svg`,
          title: `Pay ${label}: ${amount} ${fiat.toUpperCase()}`,
          description: `Live CoinGecko quote: ${solAmount.toFixed(5)} SOL (~$${(amount / fiatPerUsd).toFixed(2)} USD). Data powered by CoinGecko API.`,
          label: `Pay ${solAmount.toFixed(4)} SOL`,
        });
      }

      if (req.method === "POST") {
        const body = await readBodyJson(req);
        if (!body?.account || !isValidPubkey(body.account)) {
          return sendJson(res, 400, { error: "Missing valid Solana payer account." });
        }
        const cluster = url.searchParams.get("cluster") === "devnet" ? "devnet" : "mainnet-beta";
        const transaction = await buildSolTransferTransaction({
          payer: body.account,
          recipient,
          solAmount,
          cluster,
        });
        return sendJson(res, 200, {
          transaction,
          message: `Paying ${amount} ${fiat.toUpperCase()} (${solAmount.toFixed(5)} SOL) to ${label}. Data powered by CoinGecko API.`,
        });
      }
    }

    // Serve static frontend files
    const safePath = p === "/" ? "/index.html" : p;
    const fullPath = path.normalize(path.join(PUBLIC_DIR, safePath));
    if (fullPath.startsWith(PUBLIC_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      const ext = path.extname(fullPath);
      res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    return sendJson(res, 404, { error: "Route not found", path: p });
  } catch (err) {
    return sendJson(res, 502, {
      error: "Service error",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

const isMain = process.argv[1] && new URL(import.meta.url).pathname === process.argv[1];
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "0.0.0.0";
  http.createServer(handleRequest).listen(port, host, () => {
    console.log(`SolCheck Blink & Pay listening on http://${host}:${port} (CoinGecko tier=${getTier()})`);
  });
}
