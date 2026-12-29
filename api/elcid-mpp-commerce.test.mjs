import test from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify as nodeVerify } from "node:crypto";
import { readFileSync } from "node:fs";
import { Challenge } from "mppx";
import { validate } from "mppx/discovery";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { fetchRequest } from "./elcid-v1.js";
import searchHandler from "./elcid-agent-search.js";
import webBotAuthHandler from "./elcid-web-bot-auth-directory.js";
import {
  ELCID_AUDIT_OFFER,
  ELCID_CORPORATE_RECEIVER,
  ELCID_GROUP_QUOTE_OFFER,
  ELCID_V1_ROOT_OFFER,
} from "../elcid-server/x402-merchant.js";

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

test("OpenAPI declares valid MPP x-payment-info on Base Mainnet and cross-links AUMARA", () => {
  const spec = readJson("elcid-site/openapi.json");
  assert.deepEqual(validate(spec), []);
  assert.equal(spec["x-payment-info"], undefined);
  assert.equal(spec.paths["/api/availability"].get["x-payment-info"], undefined);

  const rootOffers = spec.paths["/api/v1"].get["x-payment-info"].offers;
  assert.equal(rootOffers.length, 1);
  assert.equal(rootOffers[0].intent, "charge");
  assert.equal(rootOffers[0].method, "evm");
  assert.equal(rootOffers[0].amount, ELCID_V1_ROOT_OFFER.priceAtomic);
  assert.equal(rootOffers[0].currency, ELCID_CORPORATE_RECEIVER.assetAddress);

  const liveOffers = spec.paths["/api/v1/live"].get["x-payment-info"].offers;
  assert.equal(liveOffers.length, 1);
  assert.equal(liveOffers[0].intent, "charge");
  assert.equal(liveOffers[0].method, "evm");
  assert.equal(liveOffers[0].amount, ELCID_AUDIT_OFFER.priceAtomic);
  assert.equal(liveOffers[0].currency, ELCID_CORPORATE_RECEIVER.assetAddress);

  for (const method of ["get", "post"]) {
    const offers = spec.paths["/api/v1/group-quote"][method]["x-payment-info"].offers;
    assert.equal(offers.length, 1);
    assert.equal(offers[0].intent, "charge");
    assert.equal(offers[0].method, "evm");
    assert.equal(offers[0].amount, ELCID_GROUP_QUOTE_OFFER.priceAtomic);
    assert.equal(offers[0].currency, ELCID_CORPORATE_RECEIVER.assetAddress);
  }

  assert.ok(spec["x-service-info"].relatedProperties.some((p) => p.url === "https://www.aumara.me"));
});

test("/api/v1/live and /api/v1/group-quote emit dual MPP + x402 v2 402 headers on Base Mainnet", async () => {
  const prev = process.env.ELCID_X402_MAINNET_ENABLED;
  process.env.ELCID_X402_MAINNET_ENABLED = "1";
  try {
    for (const [path, expectedAmount, method, expectedResourceUrl] of [
      ["/api/v1", "10000", "GET", "https://www.elcidspain.com/api/v1"],
      ["/api/v1/live", "10000", "GET", "https://www.elcidspain.com/api/v1/live"],
      ["/api/v1/group-quote?checkIn=2027-02-10&checkOut=2027-02-12&adults=4", "250000", "GET", "https://www.elcidspain.com/api/v1/group-quote"],
      ["/api/v1/group-quote", "250000", "POST", "https://www.elcidspain.com/api/v1/group-quote"],
    ]) {
      const res = await fetchRequest(
        new Request(`https://www.elcidspain.com${path}`, {
          method,
          ...(method === "POST"
            ? {
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ checkIn: "2027-02-10", checkOut: "2027-02-12", adults: 4 }),
              }
            : {}),
        })
      );
      assert.equal(res.status, 402);
      assert.equal(res.headers.get("cache-control"), "no-store");

      const pr = decodePaymentRequiredHeader(res.headers.get("payment-required"));
      assert.equal(pr.x402Version, 2);
      assert.equal(pr.resource.url, expectedResourceUrl);
      assert.equal(pr.accepts[0].network, "eip155:8453");
      assert.equal(pr.accepts[0].payTo.toLowerCase(), ELCID_CORPORATE_RECEIVER.walletAddress.toLowerCase());
      assert.equal(pr.accepts[0].asset.toLowerCase(), ELCID_CORPORATE_RECEIVER.assetAddress.toLowerCase());
      assert.equal(pr.accepts[0].amount, expectedAmount);

      const mpp = Challenge.fromResponse(res);
      assert.equal(mpp.method, "evm");
      assert.equal(mpp.intent, "charge");
      assert.equal(mpp.realm, "www.elcidspain.com");
      assert.equal(mpp.request.amount, expectedAmount);
      assert.equal(mpp.request.currency.toLowerCase(), ELCID_CORPORATE_RECEIVER.assetAddress.toLowerCase());
      assert.equal(mpp.request.recipient.toLowerCase(), ELCID_CORPORATE_RECEIVER.walletAddress.toLowerCase());
      assert.equal(mpp.request.methodDetails.chainId, 8453);
    }

    const dual = await fetchRequest(
      new Request("https://www.elcidspain.com/api/v1/live", {
        headers: { authorization: "Payment invalid", "payment-signature": "invalid" },
      })
    );
    assert.equal(dual.status, 400);

    process.env.ELCID_X402_MAINNET_ENABLED = "0";
    const disabled = await fetchRequest(new Request("https://www.elcidspain.com/api/v1/live"));
    assert.equal(disabled.status, 503);
  } finally {
    if (prev === undefined) delete process.env.ELCID_X402_MAINNET_ENABLED;
    else process.env.ELCID_X402_MAINNET_ENABLED = prev;
  }
});

test("Commerce discovery docs enforce brand guardrails and cross-link AUMARA", () => {
  const files = [
    "elcid-site/openapi.json",
    "elcid-site/.well-known/agent-card.json",
    "elcid-site/.well-known/mcp/server-card.json",
    "elcid-site/.well-known/x402.json",
    "elcid-site/.well-known/acp.json",
    "elcid-site/.well-known/ucp",
    "elcid-server/x402-merchant.js",
    "api/elcid-v1.js",
  ];
  for (const file of files) {
    const raw = readFileSync(file, "utf8");
    assert.doesNotMatch(raw, /\bglamping\b/i, `${file} must not mention glamping`);
    assert.doesNotMatch(raw, /\bluxury\b/i, `${file} must not mention luxury`);
    assert.doesNotMatch(raw, /\bEl Cid Spain\b/i, `${file} must not use El Cid Spain as brand name`);
  }

  const card = readJson("elcid-site/.well-known/agent-card.json");
  const ap2 = card.capabilities.extensions.find((e) => e.uri.includes("/ap2/"));
  assert.deepEqual(ap2.params.roles, ["merchant"]);
  const x402Ext = card.capabilities.extensions.find((e) => e.uri === "https://www.x402.org/");
  assert.equal(x402Ext.params.network, "eip155:8453");
  assert.equal(x402Ext.params.receiver, ELCID_CORPORATE_RECEIVER.walletAddress);
  assert.equal(x402Ext.params.relatedSisterProperty.url, "https://www.aumara.me");

  const acp = readJson("elcid-site/.well-known/acp.json");
  assert.equal(acp.capabilities.checkout.agent_completes_payment, false);
  assert.equal(acp.continue_url, "https://beds24.com/booking2.php?propid=324903");

  const ucp = readJson("elcid-site/.well-known/ucp");
  assert.equal(ucp.payment_policy.agent_auto_charge, false);
  assert.equal(ucp.continue_url, "https://beds24.com/booking2.php?propid=324903");
});

function createMockRes() {
  const headers = new Map();
  let body = "";
  return {
    statusCode: 200,
    setHeader(key, value) {
      headers.set(key.toLowerCase(), String(value));
    },
    getHeader(key) {
      return headers.get(key.toLowerCase());
    },
    end(chunk = "") {
      if (chunk) body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
    },
    getBody() {
      return body;
    },
  };
}

test("Agent search, HTML meta, Markdown front-matter, Poppy, and Web Bot Auth directory pass parity checks", async () => {
  const searchRes = createMockRes();
  searchHandler({ method: "GET", url: "/.well-known/search?q=about" }, searchRes);
  assert.equal(searchRes.statusCode, 200);
  assert.equal(searchRes.getHeader("content-type"), "text/markdown; charset=utf-8");
  assert.equal(searchRes.getHeader("accept-query"), "q");
  assert.match(searchRes.getBody(), /# El Cid Country Club public search/);
  assert.match(searchRes.getBody(), /https:\/\/www\.elcidspain\.com\/about/);
  assert.doesNotMatch(searchRes.getBody(), /\b(glamping|luxury|El Cid Spain)\b/i);

  const html = readFileSync("elcid-site/index.html", "utf8");
  assert.match(html, /<meta name="agent:endpoint" content="https:\/\/www\.elcidspain\.com\/\.well-known\/search\?q=\{query\}">/);
  assert.match(html, /<meta name="agent:search" content="https:\/\/www\.elcidspain\.com\/\.well-known\/search\?q=\{query\}">/);
  assert.match(html, /<meta name="agent:instructions" content="https:\/\/www\.elcidspain\.com\/llms\.txt">/);

  const md = readFileSync("elcid-site/index.md", "utf8");
  assert.match(md, /^---\r?\nagent:\r?\n\s+endpoint: "https:\/\/www\.elcidspain\.com\/\.well-known\/search\?q=\{query\}"/);
  assert.match(md, /EL CID Country Club/);

  const poppy = readJson("elcid-site/.well-known/poppy.json");
  assert.equal(poppy.protocol_version, "0.1");
  assert.equal(poppy.organization.name, "El Cid Country Club");
  assert.equal(poppy.organization.domain, "www.elcidspain.com");

  const dirRes = createMockRes();
  await webBotAuthHandler(
    { method: "GET", url: "/.well-known/http-message-signatures-directory", headers: { host: "www.elcidspain.com" } },
    dirRes,
  );
  assert.equal(dirRes.statusCode, 200);
  assert.equal(dirRes.getHeader("content-type"), "application/http-message-signatures-directory+json");
  const dirJson = JSON.parse(dirRes.getBody());
  assert.equal(dirJson.keys.length, 1);
  assert.equal(dirJson.keys[0].kty, "OKP");
  assert.equal(dirJson.keys[0].crv, "Ed25519");
  assert.equal(dirJson.keys[0].d, undefined, "private key parameter d must never be exposed");

  const sigInput = dirRes.getHeader("signature-input");
  const sig = dirRes.getHeader("signature");
  assert.ok(sigInput && sigInput.startsWith('sig1=("@authority";req);alg="ed25519";'));
  assert.ok(sig && sig.startsWith("sig1=:") && sig.endsWith(":"));
  const params = sigInput.slice("sig1=".length);
  const sigBytes = Buffer.from(sig.slice("sig1=:".length, -1), "base64");
  const base = `"@authority";req: www.elcidspain.com\n"@signature-params": ${params}`;
  const pubKeyObj = createPublicKey({ key: dirJson.keys[0], format: "jwk" });
  assert.equal(nodeVerify(null, Buffer.from(base, "utf8"), pubKeyObj, sigBytes), true);
});
