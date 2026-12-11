# SolCheck — Plain-English Solana Safety & Local-Currency Pay

> **CoinGecko × Superteam Long Tail Hackathon — Consumer Apps Track**
> *Built from scratch between December 1–15, 2026.*

**SolCheck** turns complex Solana on-chain telemetry and CoinGecko long-tail market data into three everyday consumer flows with **zero crypto jargon**:

1. **Check Before You Swap** — Paste any of the 51M+ Solana tokens and get a 2-second Traffic-Light Safety Verdict (`GREEN / AMBER / RED`, 0–100 score), live price in your local fiat currency (`MXN, USD, EUR, GBP, BRL, PHP, CAD, NGN`), DEX liquidity depth, on-chain Mint/Freeze authority audit, top-10 holder concentration, and a **1-click shareable Solana Blink URL**.
2. **Pay in Your Local Currency** — Merchants enter a bill in `MXN`, `USD`, `EUR`, `GBP`, `BRL`, `PHP`, `CAD`, or `NGN`; customers pay with **SOL, USDC, JUP, BONK, or any Solana token**. SolCheck quotes the live CoinGecko fiat & on-chain rate, verifies DEX liquidity safety, generates a scannable **Solana Pay QR code**, and exposes a spec-compliant **Solana Action / Blink**.
3. **Plain-English Wallet Digest** — Connect Phantom/Solflare or paste any Solana public address to get a concise, plain-English summary of SOL + SPL holdings valued in your home currency.

---

## Screenshots

### 1. Pre-Swap Plain-English Token Safety Shield + Trending Long-Tail Pools
![Pre-Swap Safety Check](screenshots/01-token-check.png)

### 2. Local-Currency Multi-Token Solana Pay Checkout (QR + Shareable Blink)
![Multi-Fiat Solana Pay QR Checkout](screenshots/02-fiat-checkout-qr.png)

### 3. Plain-English Wallet Digest
![Plain-English Wallet Digest](screenshots/03-wallet-digest.png)

---

## How CoinGecko API is Used

All market prices, fiat exchange rates, liquidity reserves, 24h trading volumes, buy/sell order flow, and trending Solana pools are powered live by the **CoinGecko API** (properly attributed throughout the UI and Solana Actions payloads):

- **Onchain Solana Token & Top Pools** (`/onchain/networks/solana/tokens/{address}?include=top_pools` with automatic Analyst/Pro `x-cg-pro-api-key` support and keyless public fallback): drives price, total DEX reserve USD, pool age, 24h volume, and 24h buy/sell ratios for the safety score.
- **Onchain Trending Solana Pools** (`/onchain/networks/solana/trending_pools`): powers the live long-tail discovery feed so consumers can inspect trending pools in one tap.
- **Multi-Fiat Simple Price** (`/simple/price` across `USD, MXN, EUR, GBP, BRL, CAD, AUD, PHP, NGN, JPY`): powers merchant checkout quotes in local fiat currencies and localized wallet digests.
- **Multi-Token Onchain Pricing** (`/onchain/simple/networks/solana/token_price/{addresses}`): prices SPL and Token-2022 wallet balances in one batched call.

*Data powered by [CoinGecko API](https://www.coingecko.com/en/api).*

---

## How Solana is Used

- **Solana Actions & Blinks (Spec v2.1.3)**:
  - Serves CORS-compliant `/actions.json`, `GET/POST /api/actions/check/:mint`, and `GET/POST /api/actions/pay`.
  - Uses `@solana/web3.js` to fetch live blockhashes and build real serialized Solana transactions (`base64`) ready for Phantom, Solflare, Backpack, or Dialect Blinks.
- **Direct Solana JSON-RPC Security Telemetry**:
  - Calls `getAccountInfo` (`jsonParsed`) on SPL Token and Token-2022 mints to verify whether `mintAuthority` or `freezeAuthority` remain active.
  - Calls `getTokenLargestAccounts` to compute top-1 and top-10 holder concentration percentages.
  - Calls `getBalance` and `getTokenAccountsByOwner` (both SPL Token and Token-2022 programs) for live wallet digests.
- **Solana Pay URI & QR Code Generation**:
  - Generates standard `solana:<recipient>?amount=...&spl-token=...` URIs rendered as scannable QR codes.
- **Browser Wallet Connect**:
  - Supports one-click connection via Phantom, Solflare, and standard injected Solana providers.

---

## Quick Start (Run Locally in 30 Seconds)

```bash
git clone https://github.com/Otniel959/solcheck-blink-coingecko.git
cd solcheck-blink-coingecko
cp .env.example .env
# Optional: add COINGECKO_API_KEY in .env for Analyst/Pro rate limits (works out-of-the-box without a key too!)
npm install
npm test
npm start
```

Open **http://localhost:3000** in your browser.

---

## Environment Variables (`.env.example`)

Never commit real API keys. All CoinGecko requests run strictly server-side:

| Variable | Required | Description |
|---|---|---|
| `PORT` | No (default `3000`) | HTTP server port |
| `COINGECKO_API_KEY` | Optional | CoinGecko Analyst/Pro API key (`pro-api.coingecko.com`) |
| `COINGECKO_DEMO_API_KEY` | Optional | CoinGecko Demo API key (`api.coingecko.com`) |
| `SOLANA_RPC_URL` | No | Solana Mainnet RPC (defaults to public mainnet-beta) |
| `SOLANA_DEVNET_RPC_URL` | No | Solana Devnet RPC for testing Actions (`?cluster=devnet`) |

---

## Tests

```bash
npm test
```

Verifies the plain-English consumer verdict engine (safe blue-chip vs. rug-risk active mint/freeze/thin liquidity) and Solana Actions `/actions.json` specification headers.

---

## License

MIT
