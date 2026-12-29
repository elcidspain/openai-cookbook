// Public x402 / MPP corporate receiver facts for El Cid Country Club.
// Same corporate receiver as AUMARA and YourBest Space (EL CID VENTURES BENIDOLEIG, S.L.).
export const ELCID_ORIGIN = "https://www.elcidspain.com";

export const ELCID_CORPORATE_RECEIVER = Object.freeze({
  merchant: "EL CID VENTURES BENIDOLEIG, S.L.",
  cif: "B53816989",
  brand: "El Cid Country Club",
  propertyId: "324903",
  chainId: 8453,
  network: "eip155:8453",
  asset: "USDC",
  assetAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  walletAddress: "0xbF7FBaF74676b67f1aDAA1405997913d011eCfa7",
  facilitator: "https://facilitator.payai.network",
});

export const ELCID_V1_ROOT_OFFER = Object.freeze({
  path: "/api/v1",
  priceUsdc: "0.01",
  priceAtomic: "10000",
  description: "El Cid Country Club agent integration audit (0.01 USDC on Base Mainnet eip155:8453)",
});

export const ELCID_AUDIT_OFFER = Object.freeze({
  path: "/api/v1/live",
  priceUsdc: "0.01",
  priceAtomic: "10000",
  description: "El Cid Country Club agent integration audit (0.01 USDC on Base Mainnet eip155:8453)",
});

export const ELCID_GROUP_QUOTE_OFFER = Object.freeze({
  path: "/api/v1/group-quote",
  priceUsdc: "0.25",
  priceAtomic: "250000",
  description: "El Cid Country Club structured group lodging, retreat and event quote (0.25 USDC on Base Mainnet eip155:8453)",
});

export const SISTER_PROPERTY_AUMARA = Object.freeze({
  name: "AUMARA",
  url: "https://www.aumara.me",
  openapi: "https://www.aumara.me/openapi.json",
  agentCard: "https://www.aumara.me/.well-known/agent-card.json",
  mcp: "https://www.aumara.me/mcp",
  x402: "https://www.aumara.me/.well-known/x402",
  acp: "https://www.aumara.me/.well-known/acp.json",
  operator: "EL CID VENTURES BENIDOLEIG, S.L.",
  positioning: "Workation and retreat property in Benidoleig with private geodesic spheres and wooden houses. Separate accommodation product and inventory; never an EL CID room type.",
});

export function isElCidMainnetEnabled(env = process.env) {
  const raw = String(env.ELCID_X402_MAINNET_ENABLED ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true";
}
