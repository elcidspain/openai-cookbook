/**
 * Paid MPP (evm/charge) + x402 v2 (exact) Base Mainnet runtime for El Cid Country Club.
 * Routes:
 *   GET       /api/v1             (0.01 USDC on Base Mainnet eip155:8453)
 *   GET       /api/v1/live        (0.01 USDC on Base Mainnet eip155:8453)
 *   GET|POST  /api/v1/group-quote (0.25 USDC on Base Mainnet eip155:8453)
 * Public availability (/api/availability), MCP (/mcp), and A2A (/a2a) remain free.
 * Never creates, holds, or charges a stay reservation; human checkout completes on Beds24 (propid=324903).
 */
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { paymentMiddleware } from "@x402/hono";
import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { encodePaymentRequiredHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { Errors } from "mppx";
import { Mppx } from "mppx/server";
import { assets, evm } from "mppx/evm/server";
import { ELCID_AGENT_BOOKING_URL, quoteElCidAvailability } from "./elcid-live-availability.js";
import {
  ELCID_AUDIT_OFFER,
  ELCID_CORPORATE_RECEIVER,
  ELCID_GROUP_QUOTE_OFFER,
  ELCID_ORIGIN,
  ELCID_V1_ROOT_OFFER,
  SISTER_PROPERTY_AUMARA,
  isElCidMainnetEnabled,
} from "../elcid-server/x402-merchant.js";

const MAINNET = ELCID_CORPORATE_RECEIVER.network;
const MAX_TIMEOUT_SECONDS = 300;
const scheme = new ExactEvmScheme();
const facilitatorClient = new HTTPFacilitatorClient({ url: ELCID_CORPORATE_RECEIVER.facilitator });
const ephemeralSecret = randomBytes(32).toString("base64url");

function resolveMppSecretKey() {
  const key = process.env.MPP_SECRET_KEY;
  return key && Buffer.byteLength(key, "utf8") >= 32 ? key : ephemeralSecret;
}

function createPaidGate(offer, methods) {
  const allowedMethods = new Set(methods.map((m) => m.toUpperCase()));
  const resource = {
    url: ELCID_ORIGIN + offer.path,
    description: offer.description,
    mimeType: "application/json",
  };
  const payment = {
    scheme: scheme.scheme,
    price: "$" + offer.priceUsdc,
    network: MAINNET,
    payTo: ELCID_CORPORATE_RECEIVER.walletAddress,
    maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
  };
  const mppx = Mppx.create({
    realm: "www.elcidspain.com",
    secretKey: resolveMppSecretKey(),
    methods: [
      evm.charge({
        currency: assets.base.USDC,
        recipient: ELCID_CORPORATE_RECEIVER.walletAddress,
        async settle({ payload }) {
          const { amount, asset, extra } = await scheme.parsePrice(payment.price, payment.network);
          const requirement = {
            scheme: payment.scheme,
            network: payment.network,
            payTo: payment.payTo,
            maxTimeoutSeconds: payment.maxTimeoutSeconds,
            asset,
            amount,
            extra: extra ?? {},
          };
          const paymentPayload = {
            x402Version: 2,
            resource,
            accepted: requirement,
            payload: {
              authorization: {
                from: payload.from,
                to: payload.to,
                value: payload.value,
                validAfter: payload.validAfter,
                validBefore: payload.validBefore,
                nonce: payload.nonce,
              },
              signature: payload.signature,
            },
          };
          const verified = await facilitatorClient.verify(paymentPayload, requirement);
          if (!verified?.isValid) {
            throw new Errors.VerificationFailedError({ reason: String(verified?.invalidReason || "x402_verify_failed") });
          }
          const settled = await facilitatorClient.settle(paymentPayload, requirement);
          if (!settled?.success || !settled?.transaction) {
            throw new Errors.VerificationFailedError({ reason: String(settled?.errorReason || "x402_settle_failed") });
          }
          return { reference: settled.transaction };
        },
      }),
    ],
  });
  const mppCharge = mppx.charge({
    amount: offer.priceUsdc,
    description: offer.description,
  });
  let verifyX402;

  return async (c, next) => {
    if (!allowedMethods.has(c.req.method.toUpperCase())) return next();
    if (!isElCidMainnetEnabled()) {
      return c.json(
        { error: "mainnet_payments_not_activated", network: MAINNET, enabled: false },
        503,
        { "Cache-Control": "no-store" }
      );
    }

    const auth = c.req.header("authorization") || "";
    const hasMpp = /^Payment\s+/i.test(auth);
    const hasX402 = Boolean(c.req.header("payment-signature") || c.req.header("x-payment"));
    if (hasMpp && hasX402) {
      return c.json(
        { error: "Send either an MPP Authorization: Payment credential or an x402 payment signature, not both." },
        400,
        { "Cache-Control": "no-store" }
      );
    }

    if (hasMpp) {
      const result = await mppCharge(c.req.raw);
      if (result.status === 402) {
        const headers = new Headers(result.challenge.headers);
        headers.set("Cache-Control", "no-store");
        return new Response(result.challenge.body, { status: 402, headers });
      }
      await next();
      c.res = result.withReceipt(c.res);
      return;
    }

    if (!hasX402) {
      const { amount, asset, extra } = await scheme.parsePrice(payment.price, payment.network);
      const paymentRequired = encodePaymentRequiredHeader({
        x402Version: 2,
        error: "Payment required",
        resource,
        accepts: [
          {
            scheme: payment.scheme,
            network: payment.network,
            payTo: payment.payTo,
            maxTimeoutSeconds: payment.maxTimeoutSeconds,
            asset,
            amount,
            extra,
          },
        ],
      });
      const mppChallenge = await mppCharge(c.req.raw);
      const wwwAuth = mppChallenge.status === 402 ? mppChallenge.challenge.headers.get("WWW-Authenticate") : null;
      return c.json(
        { error: "Payment required" },
        402,
        {
          "PAYMENT-REQUIRED": paymentRequired,
          ...(wwwAuth ? { "WWW-Authenticate": wwwAuth } : {}),
          "Cache-Control": "no-store",
        }
      );
    }

    if (!verifyX402) {
      const server = new x402ResourceServer(facilitatorClient).register(MAINNET, scheme);
      const routeConfig = {};
      for (const m of methods) {
        if (m === "HEAD") continue;
        routeConfig[`${m} ${offer.path}`] = {
          accepts: [payment],
          description: offer.description,
          mimeType: "application/json",
        };
      }
      verifyX402 = paymentMiddleware(routeConfig, server);
    }
    return verifyX402(c, next);
  };
}

const AUDIT_SOURCES = [
  ["openapi", "/openapi.json"],
  ["a2a_agent_card", "/.well-known/agent-card.json"],
  ["mcp_server_card", "/.well-known/mcp/server-card.json"],
  ["x402_discovery", "/.well-known/x402.json"],
  ["acp_discovery", "/.well-known/acp.json"],
  ["ucp_discovery", "/.well-known/ucp"],
  ["api_catalog", "/.well-known/api-catalog"],
];

async function inspectSource(name, path) {
  try {
    const response = await fetch(ELCID_ORIGIN + path, {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4500),
    });
    const type = response.headers.get("content-type") || "";
    const body = (await response.text()).slice(0, 262145);
    let validJson = false;
    if (type.includes("json") && body.length <= 262144) {
      try {
        const parsed = JSON.parse(body);
        validJson = parsed !== null && typeof parsed === "object";
      } catch {}
    }
    return { name, path, httpStatus: response.status, validJson, ok: response.ok && validJson };
  } catch {
    return { name, path, httpStatus: null, validJson: false, ok: false };
  }
}

async function buildGroupQuote({ checkIn, checkOut, adults, children, eventType }) {
  const availability = await quoteElCidAvailability({ checkIn, checkOut, adults, children });
  return {
    schema: "elcid.group-quote.v1",
    product: "El Cid Country Club structured group lodging, retreat and event quote",
    brand: ELCID_CORPORATE_RECEIVER.brand,
    merchant: ELCID_CORPORATE_RECEIVER.merchant,
    propertyId: ELCID_CORPORATE_RECEIVER.propertyId,
    paidContent: true,
    network: MAINNET,
    currency: "USDC (Base Mainnet)",
    generatedAt: new Date().toISOString(),
    eventType: eventType || "group-lodging",
    stay: {
      checkIn: availability.checkIn,
      checkOut: availability.checkOut,
      nights: availability.nights,
      adults: availability.adults,
      children: availability.children,
    },
    inventory: availability.inventory,
    allAvailabilityUrl: availability.allAvailabilityUrl,
    humanCheckout: "https://beds24.com/booking2.php?propid=324903",
    directBooking: ELCID_AGENT_BOOKING_URL,
    privateEventsAndDining: {
      note: "Breakfast, day service, dinners, private tables, group lodging and retreats are coordinated directly with El Cid Country Club.",
      email: "elcidspain@gmail.com",
      whatsapp: "https://wa.me/34622914323",
    },
    sisterProperty: SISTER_PROPERTY_AUMARA,
    reservationCreated: false,
    note: "Live Beds24 availability quote for El Cid Country Club (propid=324903). Stays are booked and paid by the guest via Beds24 checkout. This paid API response does not create or hold a reservation.",
  };
}

function badRequest(c, error) {
  return c.json(
    {
      ok: false,
      error,
      exampleGet: "/api/v1/group-quote?checkIn=2027-02-10&checkOut=2027-02-13&adults=6&children=0&eventType=retreat",
      examplePost: { checkIn: "2027-02-10", checkOut: "2027-02-13", adults: 6, children: 0, eventType: "retreat" },
    },
    400,
    { "Cache-Control": "no-store" }
  );
}

export const app = new Hono();

app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "HEAD", "OPTIONS"],
    allowHeaders: ["Authorization", "PAYMENT-SIGNATURE", "X-PAYMENT", "Idempotency-Key", "Accept", "Content-Type"],
    exposeHeaders: ["WWW-Authenticate", "Payment-Receipt", "PAYMENT-REQUIRED", "PAYMENT-RESPONSE"],
  })
);

app.use(ELCID_V1_ROOT_OFFER.path, createPaidGate(ELCID_V1_ROOT_OFFER, ["GET", "HEAD"]));
app.use(ELCID_AUDIT_OFFER.path, createPaidGate(ELCID_AUDIT_OFFER, ["GET", "HEAD"]));
app.use(ELCID_GROUP_QUOTE_OFFER.path, createPaidGate(ELCID_GROUP_QUOTE_OFFER, ["GET", "POST", "HEAD"]));

async function handleAudit(c) {
  const checks = await Promise.all(AUDIT_SOURCES.map(([name, path]) => inspectSource(name, path)));
  const passing = checks.filter((x) => x.ok).length;
  return c.json(
    {
      schema: "elcid.agent.integration-audit.v1",
      product: "El Cid Country Club agent integration audit",
      brand: ELCID_CORPORATE_RECEIVER.brand,
      merchant: ELCID_CORPORATE_RECEIVER.merchant,
      generatedAt: new Date().toISOString(),
      source: ELCID_ORIGIN,
      network: MAINNET,
      currency: "USDC (Base Mainnet)",
      receiver: ELCID_CORPORATE_RECEIVER.walletAddress,
      paidContent: true,
      status: passing === checks.length ? "healthy" : "degraded",
      totalChecks: checks.length,
      passingChecks: passing,
      checks,
      freePublicDiscovery: true,
      humanCheckout: "https://beds24.com/booking2.php?propid=324903",
      sisterProperty: SISTER_PROPERTY_AUMARA,
    },
    200,
    { "Cache-Control": "private, no-store" }
  );
}

app.get(ELCID_V1_ROOT_OFFER.path, handleAudit);
app.get(ELCID_AUDIT_OFFER.path, handleAudit);

app.get(ELCID_GROUP_QUOTE_OFFER.path, async (c) => {
  const url = new URL(c.req.url);
  const checkIn = url.searchParams.get("checkIn") || "";
  const checkOut = url.searchParams.get("checkOut") || "";
  const adults = Number(url.searchParams.get("adults") || "2");
  const children = Number(url.searchParams.get("children") || "0");
  const eventType = url.searchParams.get("eventType") || "group-lodging";
  if (!checkIn || !checkOut) return badRequest(c, "missing_dates");
  try {
    return c.json(await buildGroupQuote({ checkIn, checkOut, adults, children, eventType }), 200, {
      "Cache-Control": "private, no-store",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "quote_unavailable";
    const status = /must be|valid date|stay must/.test(message) ? 400 : 502;
    return c.json({ ok: false, error: status === 400 ? message : "quote_unavailable" }, status, {
      "Cache-Control": "no-store",
    });
  }
});

app.post(ELCID_GROUP_QUOTE_OFFER.path, async (c) => {
  let body = {};
  try {
    body = await c.req.json();
  } catch {
    return badRequest(c, "invalid_json");
  }
  const checkIn = String(body?.checkIn || "");
  const checkOut = String(body?.checkOut || "");
  const adults = Number(body?.adults ?? 2);
  const children = Number(body?.children ?? 0);
  const eventType = String(body?.eventType || "group-lodging");
  if (!checkIn || !checkOut) return badRequest(c, "missing_dates");
  try {
    return c.json(await buildGroupQuote({ checkIn, checkOut, adults, children, eventType }), 200, {
      "Cache-Control": "private, no-store",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "quote_unavailable";
    const status = /must be|valid date|stay must/.test(message) ? 400 : 502;
    return c.json({ ok: false, error: status === 400 ? message : "quote_unavailable" }, status, {
      "Cache-Control": "no-store",
    });
  }
});

export function fetchRequest(request) {
  return app.fetch(request);
}

function buildCanonicalUrl(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host || "www.elcidspain.com";
  const proto = req.headers["x-forwarded-proto"] || "https";
  const parsed = new URL(req.url || "/", `${proto}://${host}`);
  const routeHint = parsed.searchParams.get("route");
  if (parsed.pathname === "/api/elcid-v1" || routeHint) {
    if (routeHint === "v1") parsed.pathname = ELCID_V1_ROOT_OFFER.path;
    else if (routeHint === "live") parsed.pathname = ELCID_AUDIT_OFFER.path;
    else if (routeHint === "group-quote") parsed.pathname = ELCID_GROUP_QUOTE_OFFER.path;
    parsed.searchParams.delete("route");
  }
  return parsed.toString();
}

async function readRequestBody(req) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return undefined;
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === "string") return req.body;
    return JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

export default async function handler(req, res) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers || {})) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else if (value !== undefined) {
      headers.set(key, String(value));
    }
  }
  const body = await readRequestBody(req);
  const request = new Request(buildCanonicalUrl(req), {
    method: req.method || "GET",
    headers,
    ...(body !== undefined ? { body } : {}),
  });
  const response = await app.fetch(request);
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  if (req.method === "HEAD" || response.status === 204) {
    res.end();
    return;
  }
  const buf = Buffer.from(await response.arrayBuffer());
  res.end(buf);
}
