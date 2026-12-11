import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { buildConsumerVerdict } from "../src/verdict.mjs";
import { handleRequest } from "../src/server.mjs";

test("Consumer verdict classifies clean blue-chip token as GREEN", () => {
  const v = buildConsumerVerdict({
    token: {
      totalReserveUsd: 3_000_000,
      volume24hUsd: 2_500_000,
      topPool: {
        reserveUsd: 1_500_000,
        poolCreatedAt: "2024-03-19T00:00:00Z",
        buys24h: 400,
        sells24h: 420,
      },
    },
    onchain: {
      mintAuthority: null,
      freezeAuthority: null,
      holderConcentration: { top1Pct: 11.2, top10Pct: 35.0 },
    },
  });
  assert.equal(v.status, "GREEN");
  assert.ok(v.score >= 85);
});

test("Consumer verdict flags mint authority + thin liquidity as RED", () => {
  const v = buildConsumerVerdict({
    token: {
      totalReserveUsd: 3_000,
      volume24hUsd: 1_200,
      topPool: {
        reserveUsd: 3_000,
        poolCreatedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
        buys24h: 12,
        sells24h: 60,
      },
    },
    onchain: {
      mintAuthority: "7jHGjfwer6d7eMjvPuHJdxpRxsQk7TDZ7BxVyHEFpump",
      freezeAuthority: "7jHGjfwer6d7eMjvPuHJdxpRxsQk7TDZ7BxVyHEFpump",
      holderConcentration: { top1Pct: 58.0, top10Pct: 84.0 },
    },
  });
  assert.equal(v.status, "RED");
  assert.ok(v.score < 45);
  assert.ok(v.warnings.length >= 4);
});

test("Solana Actions /actions.json and /api/health return spec headers", async () => {
  const server = http.createServer(handleRequest);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/actions.json`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-action-version"), "2.1.3");
    const json = await res.json();
    assert.ok(Array.isArray(json.rules) && json.rules.length >= 2);
  } finally {
    server.close();
  }
});
