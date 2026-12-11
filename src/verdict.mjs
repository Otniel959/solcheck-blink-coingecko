/**
 * Plain-English Consumer Token Verdict Engine.
 * Designed so someone brand new to crypto gets a clear, jargon-free answer in 2 seconds.
 */

export function buildConsumerVerdict({ token, onchain }) {
  let score = 100;
  const warnings = [];
  const highlights = [];

  const liquidity = Number(token?.totalReserveUsd ?? token?.topPool?.reserveUsd ?? 0);
  const vol24h = Number(token?.volume24hUsd ?? token?.topPool?.volume24hUsd ?? 0);

  if (onchain?.mintAuthority) {
    score -= 30;
    warnings.push("Creator can still print unlimited new tokens (mint authority active).");
  } else if (onchain) {
    highlights.push("Fixed supply — nobody can print more tokens.");
  }

  if (onchain?.freezeAuthority) {
    score -= 22;
    warnings.push("Creator can freeze wallets and block selling (freeze authority active).");
  } else if (onchain) {
    highlights.push("Freeze protection revoked — your tokens cannot be frozen.");
  }

  if (liquidity <= 0) {
    score -= 35;
    warnings.push("No active trading pool liquidity found on Solana DEXes.");
  } else if (liquidity < 15_000) {
    score -= 26;
    warnings.push(`Very shallow pool ($${Math.round(liquidity).toLocaleString()} liquidity) — hard to sell without big price loss.`);
  } else if (liquidity < 75_000) {
    score -= 12;
    warnings.push(`Modest liquidity ($${Math.round(liquidity).toLocaleString()}) — keep trade sizes small.`);
  } else {
    highlights.push(`Healthy trading liquidity ($${Math.round(liquidity).toLocaleString()} across DEX pools).`);
  }

  if (token?.topPool?.poolCreatedAt) {
    const hours = (Date.now() - Date.parse(token.topPool.poolCreatedAt)) / 3_600_000;
    if (Number.isFinite(hours)) {
      if (hours < 12) {
        score -= 18;
        warnings.push(`Brand-new market (${hours.toFixed(1)} hours old) — higher risk of sudden rug pull.`);
      } else if (hours >= 24 * 7) {
        highlights.push(`Established market (${Math.floor(hours / 24)} days live).`);
      }
    }
  }

  const top10 = onchain?.holderConcentration?.top10Pct;
  const top1 = onchain?.holderConcentration?.top1Pct;
  if (Number.isFinite(top1) && top1 >= 45) {
    score -= 22;
    warnings.push(`One wallet holds ${top1.toFixed(1)}% of all tokens — major dump risk.`);
  } else if (Number.isFinite(top10) && top10 >= 65) {
    score -= 12;
    warnings.push(`Top 10 wallets hold ${top10.toFixed(1)}% of total supply.`);
  } else if (Number.isFinite(top10)) {
    highlights.push(`Well-distributed holders (top 10 hold ${top10.toFixed(1)}%).`);
  }

  const buys = Number(token?.topPool?.buys24h ?? 0);
  const sells = Number(token?.topPool?.sells24h ?? 0);
  if (buys + sells >= 20) {
    const sellShare = sells / (buys + sells);
    if (sellShare >= 0.72) {
      score -= 12;
      warnings.push(`Heavy selling today (${Math.round(sellShare * 100)}% of trades are sells).`);
    } else {
      highlights.push(`Active two-way trading (${buys.toLocaleString()} buys / ${sells.toLocaleString()} sells in 24h).`);
    }
  }

  if (vol24h > 50_000) {
    highlights.push(`Active market volume ($${Math.round(vol24h).toLocaleString()} in 24h).`);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let status = "GREEN";
  let headline = "Looks Healthy for Swapping";
  let plainEnglish = "Liquidity is deep, supply rules are safe, and trading activity looks normal.";

  if (score < 45) {
    status = "RED";
    headline = "High Risk — Pause Before Buying";
    plainEnglish = "Serious red flags found in liquidity, supply control, or whale concentration.";
  } else if (score < 78) {
    status = "AMBER";
    headline = "Trade Carefully — Mixed Signals";
    plainEnglish = "Not an obvious scam, but review the yellow flags below before committing size.";
  }

  return { score, status, headline, plainEnglish, warnings, highlights };
}
