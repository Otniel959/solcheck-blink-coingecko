import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export function getRpcUrl(cluster = "mainnet-beta") {
  return cluster === "devnet"
    ? process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com"
    : process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
}

async function rpc(method, params, cluster = "mainnet-beta") {
  const res = await fetch(getRpcUrl(cluster), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || "Solana RPC error");
  return json.result;
}

export function isValidPubkey(str) {
  try {
    new PublicKey(str);
    return true;
  } catch {
    return false;
  }
}

export async function inspectTokenOnchain(mint, cluster = "mainnet-beta") {
  const infoRes = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }], cluster);
  const info = infoRes?.value?.data?.parsed?.info;
  if (!info) return null;

  const supplyNum = Number(info.supply ?? 0);
  let holderConcentration = null;
  if (supplyNum > 0) {
    const largest = await rpc("getTokenLargestAccounts", [mint], cluster).catch(() => null);
    const items = largest?.value ?? [];
    if (items.length) {
      const top10 = items.slice(0, 10);
      const top1Pct = (Number(top10[0]?.amount ?? 0) / supplyNum) * 100;
      const top10Pct = (top10.reduce((s, x) => s + Number(x.amount ?? 0), 0) / supplyNum) * 100;
      holderConcentration = {
        top1Pct: Number(top1Pct.toFixed(2)),
        top10Pct: Number(top10Pct.toFixed(2)),
      };
    }
  }

  return {
    program: infoRes?.value?.owner === TOKEN_2022_PROGRAM ? "Token-2022" : "SPL Token",
    decimals: info.decimals ?? 0,
    supply: info.supply ?? "0",
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    holderConcentration,
  };
}

export async function fetchWalletHoldings(address, cluster = "mainnet-beta") {
  const [bal, spl, spl22] = await Promise.all([
    rpc("getBalance", [address], cluster),
    rpc("getTokenAccountsByOwner", [address, { programId: TOKEN_PROGRAM }, { encoding: "jsonParsed" }], cluster),
    rpc("getTokenAccountsByOwner", [address, { programId: TOKEN_2022_PROGRAM }, { encoding: "jsonParsed" }], cluster).catch(() => ({ value: [] })),
  ]);

  const solBalance = Number(bal?.value ?? 0) / LAMPORTS_PER_SOL;
  const holdings = [];

  for (const item of [...(spl?.value ?? []), ...(spl22?.value ?? [])]) {
    const info = item?.account?.data?.parsed?.info;
    const uiAmount = Number(info?.tokenAmount?.uiAmount ?? 0);
    if (!info || uiAmount <= 0) continue;
    holdings.push({
      mint: info.mint,
      uiAmount,
      decimals: info.tokenAmount?.decimals ?? 0,
    });
  }

  return { address, cluster, solBalance, holdings };
}

/**
 * Builds a real serialized Solana SOL transfer transaction for Solana Actions / Blinks.
 */
export async function buildSolTransferTransaction({ payer, recipient, solAmount, cluster = "mainnet-beta" }) {
  const connection = new Connection(getRpcUrl(cluster), "confirmed");
  const fromPubkey = new PublicKey(payer);
  const toPubkey = new PublicKey(recipient);
  const lamports = Math.max(1, Math.round(Number(solAmount) * LAMPORTS_PER_SOL));

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({
    feePayer: fromPubkey,
    blockhash,
    lastValidBlockHeight,
  }).add(
    SystemProgram.transfer({
      fromPubkey,
      toPubkey,
      lamports,
    })
  );

  const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  return serialized.toString("base64");
}
