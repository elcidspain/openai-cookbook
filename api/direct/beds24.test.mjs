import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { buildCheckoutSessionParams, createConfirmedBeds24Booking, getLiveQuote, publicSessionSummary } from "./beds24.mjs";
import quoteHandler from "../booking/quote.js";
import checkoutHandler from "../booking/checkout.js";
import webhookHandler from "../webhooks/stripe.js";

const future = { checkIn: "2027-06-12", checkOut: "2027-06-15", adults: 2, children: 0 };

function jsonResponse(body, ok = true) {
  return { ok, json: async () => body };
}

test("quote uses the Beds24 price and ignores a browser amount", async () => {
  const fetchImpl = async (url, init) => {
    assert.equal(url, "https://api.beds24.com/json/getAvailabilities");
    const body = JSON.parse(init.body);
    assert.equal(body.propId, "324903");
    assert.equal(body.numAdult, "2");
    return jsonResponse({
      "674484": { roomsavail: 1, price: 264, currency: "EUR" },
      "674485": { roomsavail: 0, price: 9999, currency: "EUR" },
      "674486": { roomsavail: 1, price: 180.5, currency: "EUR" },
    });
  };
  const quote = await getLiveQuote({ ...future, price: 1, roomId: "674486" }, { fetchImpl, today: "2027-01-01" });
  assert.equal(quote.rooms.length, 1);
  assert.equal(quote.rooms[0].totalEur, 180.5);
  assert.equal(quote.rooms[0].totalCents, 18050);
});

test("checkout session is a 30-minute EUR payment with the 72-hour policy", () => {
  const now = Date.parse("2027-06-01T00:00:00Z");
  const message = "100% payment now. Free full refund until 09.06.2027 15:00 CEST (72h before check-in). Non-refundable after.";
  const params = buildCheckoutSessionParams({
    now,
    stay: { ...future, nights: 3, roomId: "674486" },
    room: { roomId: "674486", name: "Studio", bookable: true, totalCents: 18050 },
    guest: { firstName: "Ada", lastName: "Guest", email: "ada@example.test", phone: "+34600000000" },
    policy: {
      message,
      acceptedAt: "2027-06-01T00:00:00.000Z",
      freeCancelUntilIso: "2027-06-09T13:00:00.000Z",
      nonRefundableAtBooking: false,
      checkInHour: 15,
    },
  });
  assert.equal(params.mode, "payment");
  assert.equal(params.currency, undefined);
  assert.equal(params.expires_at, Math.floor(now / 1000) + 1800);
  assert.equal(params.line_items[0].price_data.currency, "eur");
  assert.equal(params.line_items[0].price_data.unit_amount, 18050);
  assert.equal(params.metadata.site, "elcidspain");
  assert.equal(params.metadata.propId, "324903");
  assert.equal(params.metadata.policy_version, "100_prepay_72h_v1");
  assert.equal(params.consent_collection, undefined);
  assert.deepEqual(params.payment_intent_data.metadata, params.metadata);
  assert.match(params.success_url, /https:\/\/www\.elcidspain\.com\/booking\/success\?session_id=\{CHECKOUT_SESSION_ID\}$/);
});

test("confirmed booking is idempotent and does not post twice", async () => {
  process.env.ELCID_BEDS24_REFRESH_TOKEN = "r".repeat(120);
  process.env.ELCID_BEDS24_OWNER_ID = "424242";
  process.env.ELCID_BEDS24_PAYMENT_DIRECTION = "-1";
  const store = { posts: 0, rows: [] };
  const fetchImpl = async (url, init) => {
    const href = String(url);
    if (href.endsWith("/authentication/token")) return jsonResponse({ token: "t".repeat(40) });
    if (href.endsWith("/authentication/details")) {
      return jsonResponse({ validToken: true, token: { ownerId: 424242, scopes: ["read:bookings", "write:bookings", "read:bookings-personal", "write:bookings-personal", "read:bookings-financial", "write:bookings-financial", "read:inventory", "read:properties"] } });
    }
    if (href.includes("/bookings?") && (!init || init.method === "GET")) return jsonResponse({ success: true, data: store.rows });
    if (href.endsWith("/bookings") && init?.method === "POST") {
      store.posts += 1;
      const body = JSON.parse(init.body);
      assert.equal(body[0].status, "confirmed");
      assert.equal(body[0].propertyId, 324903);
      assert.equal(body[0].roomId, 674486);
      assert.equal(body[0].referer, "ELCID_DIRECT_STRIPE");
      assert.equal(body[0].apiReference, "cs_test_session123");
      assert.match(body[0].notes, /72h before 15:00 Europe\/Madrid/);
      assert.equal(body[0].invoiceItems[1].amount, -180.5);
      store.rows = [{ id: 88, propertyId: 324903, apiReference: body[0].apiReference, status: "confirmed" }];
      return jsonResponse([{ success: true }]);
    }
    throw new Error("unexpected " + href);
  };
  const input = {
    stripeSessionId: "cs_test_session123",
    roomId: "674486",
    ...future,
    firstName: "Ada",
    lastName: "Guest",
    email: "ada@example.test",
    phone: "+34600000000",
    totalEur: 180.5,
    policyNote: "Paid 100% via Stripe (cs_test_session123). Policy: Free refund until 2027-06-09T13:00:00.000Z (72h before 15:00 Europe/Madrid); non-refundable after.",
  };
  const created = await createConfirmedBeds24Booking(input, { fetchImpl });
  const again = await createConfirmedBeds24Booking(input, { fetchImpl });
  assert.equal(created.created, true);
  assert.equal(again.created, false);
  assert.equal(store.posts, 1);
});

test("quote route returns the server price and the Madrid cutoff", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => jsonResponse({ "674484": { roomsavail: 1, price: 264, currency: "EUR" } });
  try {
    const res = { statusCode: 0, body: null, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await quoteHandler({ method: "POST", body: { ...future, todayIgnored: true } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.currency, "EUR");
    assert.equal(res.body.rooms.find((room) => room.roomId === "674484").totalEur, 264);
    assert.equal(res.body.policy.version, "100_prepay_72h_v1");
    assert.match(res.body.policy.freeCancelUntilHumanMadrid, /CEST|CET/);
  } finally {
    globalThis.fetch = original;
  }
});

test("checkout rejects a missing policy before Stripe or Beds24", async () => {
  let called = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => { called = true; throw new Error("network"); };
  try {
    const res = { statusCode: 0, body: null, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await checkoutHandler({ method: "POST", headers: {}, body: { ...future, roomId: "674486", policyAccepted: false } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "policy_not_accepted");
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});

test("webhook rejects a bad signature and does not write a booking", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_" + "ab".repeat(16);
  let called = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => { called = true; throw new Error("network"); };
  try {
    const res = { statusCode: 0, body: null, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await webhookHandler({ method: "POST", headers: { "stripe-signature": "t=1,v1=dead" }, body: Buffer.from("{}") }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "invalid_signature");
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});

test("public summary omits the guest name, email and phone", () => {
  const summary = publicSessionSummary({
    id: "cs_test_session123",
    payment_status: "paid",
    payment_intent: "pi_123",
    metadata: {
      source: "elcid_direct_stripe",
      roomId: "674484",
      checkIn: "2027-06-12",
      checkOut: "2027-06-15",
      adults: "2",
      children: "0",
      firstName: "Ada",
      lastName: "Guest",
      email: "ada@example.test",
      phone: "+34600000000",
      totalEur: "264.00",
      free_cancel_until_utc: "2027-06-09T13:00:00.000Z",
      non_refundable_at_booking: "false",
      policy_version: "100_prepay_72h_v1",
    },
  });
  assert.equal(summary.roomName, "Triple Room");
  assert.equal(summary.email, undefined);
  assert.equal(summary.phone, undefined);
  assert.equal(summary.firstName, undefined);
  assert.equal(JSON.stringify(summary).includes("ada@example.test"), false);
});

test("stripe test header helper is available for the mock webhook", () => {
  assert.equal(typeof Stripe.webhooks.generateTestHeaderString, "function");
});
