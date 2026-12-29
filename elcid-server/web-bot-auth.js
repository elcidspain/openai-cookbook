import { createHash, createPrivateKey, generateKeyPairSync, sign as nodeSign } from "node:crypto";

export const WEB_BOT_AUTH_DIRECTORY_PATH = "/.well-known/http-message-signatures-directory";
export const WEB_BOT_AUTH_DIRECTORY_MEDIA_TYPE =
  "application/http-message-signatures-directory+json";
export const WEB_BOT_AUTH_DEFAULT_AUTHORITY = "www.elcidspain.com";

let cachedBuildKey = undefined;
let cachedEphemeralKey = null;

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePrivateJwk(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (parsed.kty !== "OKP" || parsed.crv !== "Ed25519") return null;
    if (typeof parsed.x !== "string" || typeof parsed.d !== "string") return null;
    return {
      kty: "OKP",
      crv: "Ed25519",
      x: parsed.x,
      d: parsed.d,
      kid: typeof parsed.kid === "string" ? parsed.kid : undefined,
      alg: "EdDSA",
      use: "sig",
    };
  } catch {
    return null;
  }
}

function parsePublicJwk(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (parsed.kty !== "OKP" || parsed.crv !== "Ed25519" || typeof parsed.x !== "string") return null;
    return {
      kty: "OKP",
      crv: "Ed25519",
      x: parsed.x,
      kid: typeof parsed.kid === "string" ? parsed.kid : undefined,
      alg: "EdDSA",
      use: "sig",
    };
  } catch {
    return null;
  }
}

function publicFromPrivate(jwk) {
  return {
    kty: "OKP",
    crv: "Ed25519",
    x: jwk.x,
    kid: jwk.kid,
    alg: "EdDSA",
    use: "sig",
  };
}

/** RFC 7638 JWK thumbprint for Ed25519 OKP (base64url SHA-256). */
export function jwkThumbprint(jwk) {
  const required = { crv: jwk.crv, kty: jwk.kty, x: jwk.x };
  return createHash("sha256").update(JSON.stringify(required)).digest("base64url");
}

function withMeta(jwk) {
  const kid = jwk.kid ?? jwkThumbprint(jwk);
  return { kty: "OKP", crv: "Ed25519", x: jwk.x, kid, alg: "EdDSA", use: "sig" };
}

async function loadBuildKey() {
  if (cachedBuildKey !== undefined) return cachedBuildKey;
  try {
    const mod = await import("./web-bot-auth-build-key.js");
    if (mod?.WEB_BOT_AUTH_BUILD_PUBLIC_JWK?.x && mod?.WEB_BOT_AUTH_BUILD_PRIVATE_JWK?.d) {
      cachedBuildKey = {
        publicJwk: mod.WEB_BOT_AUTH_BUILD_PUBLIC_JWK,
        privateJwk: mod.WEB_BOT_AUTH_BUILD_PRIVATE_JWK,
      };
      return cachedBuildKey;
    }
  } catch {
    // Build file not generated yet (for example in a fresh local checkout before buildCommand).
  }
  cachedBuildKey = null;
  return null;
}

function getEphemeralKey() {
  if (!cachedEphemeralKey) {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const pub = publicKey.export({ format: "jwk" });
    const priv = privateKey.export({ format: "jwk" });
    const publicJwk = { kty: "OKP", crv: "Ed25519", x: pub.x, alg: "EdDSA", use: "sig" };
    cachedEphemeralKey = { publicJwk, privateJwk: { ...publicJwk, d: priv.d } };
  }
  return cachedEphemeralKey;
}

async function loadKeyMaterial(env = process.env) {
  const envPrivate = env.WEB_BOT_AUTH_PRIVATE_JWK?.trim();
  if (envPrivate) {
    const priv = parsePrivateJwk(envPrivate);
    if (priv) {
      const pub = withMeta(publicFromPrivate(priv));
      return {
        publicKeys: [pub],
        privateJwk: { ...priv, kid: pub.kid, alg: "EdDSA", use: "sig" },
        source: "env-private",
      };
    }
  }

  const envPublic = env.WEB_BOT_AUTH_PUBLIC_JWK?.trim();
  if (envPublic) {
    const pub = parsePublicJwk(envPublic);
    if (pub) {
      return { publicKeys: [withMeta(pub)], privateJwk: null, source: "env-public" };
    }
  }

  const build = await loadBuildKey();
  const chosen = build ?? getEphemeralKey();
  const pub = withMeta({ kty: "OKP", crv: "Ed25519", x: chosen.publicJwk.x });
  const priv = {
    kty: "OKP",
    crv: "Ed25519",
    x: chosen.privateJwk.x,
    d: chosen.privateJwk.d,
    kid: pub.kid,
    alg: "EdDSA",
    use: "sig",
  };
  return { publicKeys: [pub], privateJwk: priv, source: build ? "build" : "ephemeral" };
}

export async function getWebBotAuthDirectory(env = process.env) {
  const material = await loadKeyMaterial(env);
  return {
    body: { keys: material.publicKeys },
    privateJwk: material.privateJwk,
    source: material.source,
  };
}

export function resolveRequestAuthority(headers = {}) {
  const rawHeader = headers["x-forwarded-host"] ?? headers.host ?? WEB_BOT_AUTH_DEFAULT_AUTHORITY;
  const first = Array.isArray(rawHeader) ? rawHeader[0] : String(rawHeader);
  const authority = first
    .split(",")[0]
    .trim()
    .toLowerCase()
    .replace(/:443$/, "");
  return authority || WEB_BOT_AUTH_DEFAULT_AUTHORITY;
}

/**
 * Sign directory response per Cloudflare Web Bot Auth hosting guidance
 * (tag="http-message-signatures-directory", "@authority";req).
 */
export function signDirectoryHeaders(authority, privateJwk) {
  const keyid = privateJwk.kid ?? jwkThumbprint(privateJwk);
  const created = Math.floor(Date.now() / 1000);
  const expires = created + 300;
  const nonce = createHash("sha256").update(`${keyid}.${created}`).digest("base64url");
  const params =
    `("@authority";req);alg="ed25519";keyid="${keyid}";nonce="${nonce}";` +
    `tag="http-message-signatures-directory";created=${created};expires=${expires}`;
  const signatureBase = `"@authority";req: ${authority}\n"@signature-params": ${params}`;
  const keyObject = createPrivateKey({ key: privateJwk, format: "jwk" });
  const sig = nodeSign(null, Buffer.from(signatureBase, "utf8"), keyObject).toString("base64");
  return {
    signature: `sig1=:${sig}:`,
    signatureInput: `sig1=${params}`,
  };
}
