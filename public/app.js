const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

let connectedWallet = null;

function fmtUsd(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(1)}K`;
  if (num >= 1) return `$${num.toFixed(2)}`;
  if (num > 0) return `$${num.toFixed(6)}`;
  return "$0.00";
}

function fmtFiat(n, fiat) {
  const num = Number(n || 0);
  const digits = num >= 1 ? 2 : 6;
  return `${num.toLocaleString("en-US", { maximumFractionDigits: digits })} ${fiat}`;
}

// Tab switching
$$(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    $$(".tab").forEach((b) => b.classList.remove("active"));
    $$(".panel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    $(`#tab-${btn.dataset.tab}`).classList.remove("hidden");
  });
});

// Wallet connect (Phantom / Solflare / Backpack / Solana Standard)
$("#connectWalletBtn").addEventListener("click", async () => {
  const provider = window.solana || window.phantom?.solana || window.solflare;
  if (!provider) {
    alert("No browser Solana wallet detected. Install Phantom, Solflare, or open on Solana Seeker — or paste any address manually!");
    return;
  }
  try {
    const resp = await provider.connect();
    connectedWallet = resp.publicKey.toString();
    $("#connectWalletBtn").textContent = `${connectedWallet.slice(0, 4)}…${connectedWallet.slice(-4)}`;
    $("#walletInput").value = connectedWallet;
    $("#payRecipient").value = connectedWallet;
  } catch (e) {
    alert(`Wallet connection cancelled: ${e.message || e}`);
  }
});

// Token Check
async function runTokenCheck(mint) {
  const fiat = $("#globalFiat").value;
  const out = $("#checkResult");
  out.classList.remove("hidden");
  out.innerHTML = `<div class="card muted">Running live CoinGecko + Solana RPC safety check for ${mint}...</div>`;

  try {
    const res = await fetch(`/api/check/${encodeURIComponent(mint)}?fiat=${encodeURIComponent(fiat)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Check failed");

    const v = data.verdict;
    const t = data.token;
    const oc = data.onchain;

    const warningsHtml = v.warnings.length
      ? v.warnings.map((w) => `<li>${w}</li>`).join("")
      : "<li>No major red flags detected.</li>";
    const highlightsHtml = v.highlights.length
      ? v.highlights.map((h) => `<li>${h}</li>`).join("")
      : "<li>Review on-chain telemetry carefully.</li>";

    out.innerHTML = `
      <div class="verdict-banner verdict-${v.status}">
        <div class="verdict-top">
          <div>
            <div class="muted" style="font-size:0.85rem;">${t.name} (${t.symbol}) · ${oc?.program || "Solana SPL"}</div>
            <h2 style="margin:4px 0 6px;font-size:1.35rem;">${v.headline}</h2>
            <div style="color:#e2e8f0;">${v.plainEnglish}</div>
          </div>
          <div class="score-pill">${v.score}<span style="font-size:0.95rem;color:var(--muted);">/100</span></div>
        </div>

        <div class="metrics-grid">
          <div class="metric">
            <div class="metric-label">Live Price (${data.fiat})</div>
            <div class="metric-val">${fmtFiat(t.priceFiat, data.fiat)}</div>
          </div>
          <div class="metric">
            <div class="metric-label">DEX Liquidity</div>
            <div class="metric-val">${fmtUsd(t.totalReserveUsd)}</div>
          </div>
          <div class="metric">
            <div class="metric-label">24h Volume</div>
            <div class="metric-val">${fmtUsd(t.volume24hUsd)}</div>
          </div>
          <div class="metric">
            <div class="metric-label">Mint Authority</div>
            <div class="metric-val">${oc ? (oc.mintAuthority ? "Active (Risk)" : "Revoked (Safe)") : "Unavailable"}</div>
          </div>
          <div class="metric">
            <div class="metric-label">Top 10 Holders</div>
            <div class="metric-val">${oc?.holderConcentration ? `${oc.holderConcentration.top10Pct}%` : "N/A"}</div>
          </div>
        </div>

        <div class="bullets">
          <div class="bullet-box">
            <strong>Plain-English Positives</strong>
            <ul>${highlightsHtml}</ul>
          </div>
          <div class="bullet-box">
            <strong>Things to Watch</strong>
            <ul>${warningsHtml}</ul>
          </div>
        </div>

        <div style="margin-top:14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
          <button class="btn-secondary" id="copyBlinkBtn">Copy Shareable Solana Blink URL</button>
          <span class="badge-cg">${data.attribution.label}</span>
        </div>
        <div class="code-box">${data.blinkUrl}</div>
      </div>
    `;

    $("#copyBlinkBtn").addEventListener("click", async () => {
      await navigator.clipboard?.writeText(data.blinkUrl).catch(() => {});
      $("#copyBlinkBtn").textContent = "Copied Solana Blink URL!";
    });
  } catch (err) {
    out.innerHTML = `<div class="card" style="border-color:var(--red);">Error: ${err.message}</div>`;
  }
}

$("#checkBtn").addEventListener("click", () => runTokenCheck($("#mintInput").value.trim()));
$$(".chip:not(.wallet-chip)").forEach((c) => {
  c.addEventListener("click", () => {
    $("#mintInput").value = c.dataset.mint;
    runTokenCheck(c.dataset.mint);
  });
});

// Load Trending Long-Tail Solana Pools
async function loadTrending() {
  try {
    const res = await fetch("/api/trending");
    const data = await res.json();
    const grid = $("#trendingGrid");
    grid.innerHTML = (data.pools || [])
      .map((p) => {
        const ch = Number(p.priceChange24h || 0);
        return `
          <button class="pool-card" data-mint="${p.mint}">
            <div class="pool-name">${p.name}</div>
            <div class="pool-meta">${fmtUsd(p.priceUsd)} · <span class="${ch >= 0 ? "pos" : "neg"}">${ch >= 0 ? "+" : ""}${ch.toFixed(1)}%</span></div>
            <div class="pool-meta">Liq ${fmtUsd(p.reserveUsd)} · Vol ${fmtUsd(p.volume24hUsd)}</div>
          </button>
        `;
      })
      .join("");
    $$(".pool-card").forEach((card) => {
      card.addEventListener("click", () => {
        $("#mintInput").value = card.dataset.mint;
        runTokenCheck(card.dataset.mint);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
  } catch {
    $("#trendingGrid").innerHTML = `<div class="muted">Unable to load trending pools right now.</div>`;
  }
}

// Multi-Fiat Solana Pay Checkout
async function runCheckoutQuote() {
  const amount = $("#payAmount").value;
  const fiat = $("#payFiat").value;
  const mint = $("#payToken").value;
  const recipient = $("#payRecipient").value.trim();
  const memo = $("#payMemo").value.trim();
  const out = $("#quoteResult");
  out.classList.remove("hidden");
  out.innerHTML = `<div class="card muted">Quoting live CoinGecko rate &amp; generating Solana Pay QR...</div>`;

  try {
    const qs = new URLSearchParams({ amount, fiat, mint, recipient, memo });
    const res = await fetch(`/api/checkout/quote?${qs}`);
    const q = await res.json();
    if (!res.ok) throw new Error(q.error || "Quote failed");

    out.innerHTML = `
      <div class="card">
        <div class="quote-layout">
          <div>
            <span class="badge-cg">${q.attribution.label}</span>
            <h2 style="margin-top:10px;font-size:1.4rem;">${q.fiatAmount} ${q.fiat} = ${q.tokenAmount} ${q.symbol}</h2>
            <p class="muted">≈ $${q.amountUsd} USD · Live ${q.symbol} price: ${fmtUsd(q.tokenPriceUsd)} · Liquidity check: <strong class="${q.liquiditySafe ? "pos" : "neg"}">${q.liquiditySafe ? "Sufficient DEX depth" : "Thin pool warning"}</strong></p>
            <div class="field-label" style="margin-top:12px;">Solana Pay URI</div>
            <div class="code-box">${q.solanaPayUri}</div>
            <div class="field-label" style="margin-top:12px;">Shareable Solana Action / Blink URL</div>
            <div class="code-box">${q.blinkUrl}</div>
          </div>
          <div class="qr-box">
            <img src="${q.qrDataUrl}" alt="Solana Pay QR Code" />
            <div style="color:#0f172a;font-size:0.78rem;font-weight:700;margin-top:6px;">Scan with Phantom / Seeker</div>
          </div>
        </div>
      </div>
    `;
  } catch (err) {
    out.innerHTML = `<div class="card" style="border-color:var(--red);">Error: ${err.message}</div>`;
  }
}

$("#quoteBtn").addEventListener("click", runCheckoutQuote);

// Plain-English Wallet Digest
async function runWalletDigest(addr) {
  const fiat = $("#globalFiat").value;
  const out = $("#digestResult");
  out.classList.remove("hidden");
  out.innerHTML = `<div class="card muted">Reading Solana mainnet wallet &amp; pricing tokens via CoinGecko...</div>`;

  try {
    const res = await fetch(`/api/wallet/${encodeURIComponent(addr)}?fiat=${encodeURIComponent(fiat)}`);
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || "Digest failed");

    const rows = (d.tokens || [])
      .slice(0, 8)
      .map(
        (t) => `
          <div class="metric">
            <div class="metric-label">${t.mint.slice(0, 6)}…${t.mint.slice(-4)}</div>
            <div class="metric-val">${t.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })}</div>
            <div class="muted" style="font-size:0.8rem;">${fmtFiat(t.valueFiat, d.fiat)}</div>
          </div>
        `
      )
      .join("");

    out.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>Total Balance: ${fmtFiat(d.totalFiat, d.fiat)}</h2>
          <span class="badge-cg">${d.attribution.label}</span>
        </div>
        <p style="font-size:1.05rem;line-height:1.55;">${d.digestSentence}</p>
        <div class="metrics-grid">
          <div class="metric">
            <div class="metric-label">SOL Balance</div>
            <div class="metric-val">${d.solBalance.toFixed(4)} SOL</div>
          </div>
          <div class="metric">
            <div class="metric-label">SOL 24h Move</div>
            <div class="metric-val ${d.solChange24h >= 0 ? "pos" : "neg"}">${d.solChange24h >= 0 ? "+" : ""}${d.solChange24h.toFixed(2)}%</div>
          </div>
          <div class="metric">
            <div class="metric-label">USD Value</div>
            <div class="metric-val">${fmtUsd(d.totalUsd)}</div>
          </div>
        </div>
        ${rows ? `<div class="field-label" style="margin-top:12px;">Top SPL Holdings</div><div class="metrics-grid">${rows}</div>` : ""}
      </div>
    `;
  } catch (err) {
    out.innerHTML = `<div class="card" style="border-color:var(--red);">Error: ${err.message}</div>`;
  }
}

$("#digestBtn").addEventListener("click", () => runWalletDigest($("#walletInput").value.trim()));
$$(".wallet-chip").forEach((c) => {
  c.addEventListener("click", () => {
    $("#walletInput").value = c.dataset.wallet;
    runWalletDigest(c.dataset.wallet);
  });
});

// Boot
loadTrending();
runTokenCheck("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN");
