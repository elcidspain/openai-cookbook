/** EL CID Beds24 quote and confirmed-booking write. Property 324903. Prices come only from the public availability API. */

import { beds24PolicyNote, formatMadridHuman } from "./booking-policy.mjs";

export const PROPERTY_ID = 324903;
export const ROOMS = {
  "674484": { name: "Triple Room" },
  "674485": { name: "Twin Room with Terrace" },
  "674486": { name: "Studio" },
};
const AVAILABILITY_URL = "https://api.beds24.com/json/getAvailabilities";
const BEDS24_API = "https://beds24.com/api/v2";
const SESSION_ID = /^cs_(?:test|live)_[A-Za-z0-9]+$/;
const SOURCE = "elcid_direct_stripe";
const WRITE_SCOPES = [
  "read:bookings", "write:bookings",
  "read:bookings-personal", "write:bookings-personal",
  "read:bookings-financial", "write:bookings-financial",
  "read:inventory", "read:properties",
];

export function madridToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const y = Number(parts.find((part) => part.type === "year")?.value);
  const m = Number(parts.find((part) => part.type === "month")?.value);
  const d = Number(parts.find((part) => part.type === "day")?.value);
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}

function isoDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function cleanText(value, max) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > max || /[\u0000-\u001f\u007f]/.test(text)) return null;
  return text;
}

function asInt(value) {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return Number.NaN;
}

function party(adults, children) {
  if (!Number.isInteger(adults) || adults < 1 || adults > 20) throw new Error("invalid_party");
  if (!Number.isInteger(children) || children < 0 || children > 20) throw new Error("invalid_party");
  return { adults, children };
}

export function validateStay(input, today = madridToday()) {
  if (!input || typeof input !== "object") throw new Error("invalid_dates");
  const checkIn = input.checkIn;
  const checkOut = input.checkOut;
  if (!isoDay(checkIn) || !isoDay(checkOut) || checkIn < today || checkOut <= checkIn) throw new Error("invalid_dates");
  const nights = Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000);
  if (nights < 1 || nights > 31) throw new Error("long_stay");
  const guests = party(asInt(input.adults), input.children === undefined ? 0 : asInt(input.children));
  const roomId = input.roomId === undefined || input.roomId === null || input.roomId === "" ? null : String(input.roomId);
  if (roomId && !ROOMS[roomId]) throw new Error("invalid_room");
  return { checkIn, checkOut, nights, ...guests, roomId };
}

function eurosToCents(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents) || cents < 1 || Math.abs(value * 100 - cents) > 0.001) return null;
  return cents;
}

export function guestStayHref({ checkIn, checkOut, adults, children = 0, roomId } = {}) {
  const params = new URLSearchParams();
  if (checkIn) params.set("checkin", checkIn);
  if (checkOut) params.set("checkout", checkOut);
  if (adults != null && adults !== "") params.set("adults", String(adults));
  if (children) params.set("children", String(children));
  if (roomId) params.set("room", String(roomId));
  params.set("ref", "a2a");
  return `https://www.elcidspain.com/?${params.toString()}`;
}

export async function getLiveQuote(input, { fetchImpl = fetch, today = madridToday() } = {}) {
  const stay = validateStay(input, today);
  const response = await fetchImpl(AVAILABILITY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      checkIn: stay.checkIn.replaceAll("-", ""),
      checkOut: stay.checkOut.replaceAll("-", ""),
      propId: String(PROPERTY_ID),
      numAdult: String(stay.adults),
      numChild: String(stay.children),
    }),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error("quote_unavailable");
  const raw = await response.json();
  const ids = stay.roomId ? [stay.roomId] : Object.keys(ROOMS);
  const rooms = ids.map((roomId) => {
    const meta = ROOMS[roomId];
    const item = raw?.[roomId] ?? {};
    const currency = item.currency || "EUR";
    const totalCents = currency === "EUR" ? eurosToCents(item.price) : null;
    const freeUnits = Number(item.roomsavail ?? 0);
    const bookable = totalCents !== null && Number.isFinite(freeUnits) && freeUnits > 0;
    return {
      roomId,
      name: meta.name,
      availableUnits: bookable ? Math.floor(freeUnits) : 0,
      bookable,
      totalEur: bookable ? totalCents / 100 : null,
      totalCents: bookable ? totalCents : null,
      currency: "EUR",
    };
  });
  return { ...stay, currency: "EUR", propertyId: String(PROPERTY_ID), rooms };
}

export function siteOrigin() {
  const raw = process.env.SITE_URL || "https://www.elcidspain.com";
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("site_url_invalid");
  return url.origin;
}

export function readGuest(input) {
  if (!input || typeof input !== "object") throw new Error("invalid_guest");
  const firstName = cleanText(input.firstName, 80);
  const lastName = cleanText(input.lastName, 80);
  const email = cleanText(input.email, 120);
  const phone = cleanText(input.phone, 40);
  if (!firstName || !lastName || !email || !phone) throw new Error("invalid_guest");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("invalid_guest");
  if (phone.length < 6) throw new Error("invalid_guest");
  return { firstName, lastName, email, phone };
}

export function buildCheckoutSessionParams({ room, stay, guest, policy, now = Date.now() }) {
  if (!room?.bookable || !Number.isSafeInteger(room.totalCents) || room.totalCents < 1) throw new Error("unavailable");
  if (!policy?.message || !policy.freeCancelUntilIso || !policy.acceptedAt) throw new Error("policy_not_accepted");
  const origin = siteOrigin();
  const expiresAt = Math.floor(now / 1000) + 30 * 60;
  const metadata = {
    site: "elcidspain",
    propId: String(PROPERTY_ID),
    roomId: room.roomId,
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    adults: String(stay.adults),
    children: String(stay.children),
    firstName: guest.firstName,
    lastName: guest.lastName,
    email: guest.email,
    phone: guest.phone,
    totalEur: (room.totalCents / 100).toFixed(2),
    source: SOURCE,
    policy_version: "100_prepay_72h_v1",
    policy_accepted_at: policy.acceptedAt,
    free_cancel_until_utc: policy.freeCancelUntilIso,
    non_refundable_at_booking: policy.nonRefundableAtBooking ? "true" : "false",
    checkin_hour_madrid: String(policy.checkInHour ?? 15),
  };
  return {
    mode: "payment",
    customer_email: guest.email,
    expires_at: expiresAt,
    success_url: `${origin}/booking/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/booking/cancel?checkin=${encodeURIComponent(stay.checkIn)}&checkout=${encodeURIComponent(stay.checkOut)}&room=${encodeURIComponent(room.roomId)}`,
    custom_text: { submit: { message: policy.message } },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "eur",
        unit_amount: room.totalCents,
        product_data: {
          name: `${room.name} · ${stay.checkIn} → ${stay.checkOut} · ${stay.nights} nights`,
        },
      },
    }],
    metadata,
    payment_intent_data: { metadata },
  };
}

function envValue(...names) {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string" && value !== "") return value;
  }
  return undefined;
}

function beds24Env() {
  const refreshToken = envValue("ELCID_BEDS24_REFRESH_TOKEN", "BEDS24_REFRESH_TOKEN");
  const ownerId = Number(envValue("ELCID_BEDS24_OWNER_ID", "BEDS24_OWNER_ID"));
  const direction = envValue("ELCID_BEDS24_PAYMENT_DIRECTION", "BEDS24_PAYMENT_DIRECTION");
  if (typeof refreshToken !== "string" || refreshToken.length < 100 || !Number.isSafeInteger(ownerId)) {
    throw new Error("beds24_configuration_missing");
  }
  if (direction !== "1" && direction !== "-1") throw new Error("beds24_payment_direction_missing");
  return { refreshToken, ownerId, paymentDirection: Number(direction) };
}

async function beds24Json(fetchImpl, url, init, label) {
  let response;
  try {
    response = await fetchImpl(url, { ...init, redirect: "error", cache: "no-store" });
  } catch {
    throw new Error(`${label}_transport`);
  }
  if (!response.ok) throw new Error(`${label}_http_${response.status}`);
  try { return await response.json(); } catch { throw new Error(`${label}_invalid_response`); }
}

async function beds24Access(fetchImpl) {
  const { refreshToken, ownerId } = beds24Env();
  const fresh = await beds24Json(fetchImpl, `${BEDS24_API}/authentication/token`, {
    method: "GET", headers: { refreshToken },
  }, "beds24_auth");
  if (typeof fresh.token !== "string" || fresh.token.length < 20) throw new Error("beds24_auth_invalid");
  const details = await beds24Json(fetchImpl, `${BEDS24_API}/authentication/details`, {
    method: "GET", headers: { token: fresh.token },
  }, "beds24_scope");
  const scopes = new Set(details.token?.scopes || []);
  const allowed = (scope) => scopes.has(scope) || scopes.has(`all:${scope.split(":")[1]}`);
  if (!details.validToken || details.token?.ownerId !== ownerId || WRITE_SCOPES.some((scope) => !allowed(scope))) {
    throw new Error("beds24_scope_mismatch");
  }
  return fresh.token;
}

function bookingRows(response) {
  if (!response || response.success !== true || !Array.isArray(response.data)) throw new Error("beds24_result_incomplete");
  return response.data;
}

function bookingLookupUrl(reference) {
  return `${BEDS24_API}/bookings?` + new URLSearchParams({
    propertyId: String(PROPERTY_ID),
    apiReference: reference,
    includeInvoiceItems: "true",
  });
}

function matchingBooking(rows, reference) {
  return rows.find((row) => row && row.apiReference === reference && row.propertyId === PROPERTY_ID) || null;
}

export async function createConfirmedBeds24Booking(input, { fetchImpl = fetch } = {}) {
  if (!input || !SESSION_ID.test(input.stripeSessionId || "")) throw new Error("invalid_session");
  const stay = validateStay(input, "1970-01-01");
  if (!stay.roomId) throw new Error("invalid_room");
  const guest = readGuest(input);
  const totalCents = eurosToCents(typeof input.totalEur === "number" ? input.totalEur : Number(input.totalEur));
  if (!totalCents) throw new Error("invalid_amount");
  const totalEur = totalCents / 100;
  const { paymentDirection } = beds24Env();
  const token = await beds24Access(fetchImpl);
  const reference = input.stripeSessionId;
  const lookupUrl = bookingLookupUrl(reference);
  const existing = bookingRows(await beds24Json(fetchImpl, lookupUrl, { method: "GET", headers: { token } }, "beds24_lookup"));
  const match = matchingBooking(existing, reference);
  if (match) return { created: false, bookingId: match.id, apiReference: reference };

  const room = ROOMS[stay.roomId];
  const paymentIntent = typeof input.paymentIntentId === "string" ? input.paymentIntentId : "";
  const policyNote = typeof input.policyNote === "string" && input.policyNote
    ? input.policyNote
    : beds24PolicyNote(reference, "", 15);
  const payload = {
    propertyId: PROPERTY_ID,
    roomId: Number(stay.roomId),
    status: "confirmed",
    arrival: stay.checkIn,
    departure: stay.checkOut,
    numAdult: stay.adults,
    numChild: stay.children,
    firstName: guest.firstName,
    lastName: guest.lastName,
    email: guest.email,
    phone: guest.phone,
    apiReference: reference,
    referer: "ELCID_DIRECT_STRIPE",
    price: totalEur,
    notes: policyNote,
    comments: policyNote,
    invoiceItems: [
      { type: "charge", description: `${room.name} ${stay.checkIn}–${stay.checkOut}`, qty: 1, amount: totalEur },
      { type: "payment", description: paymentIntent ? `Stripe ${paymentIntent}` : `Stripe ${reference}`, qty: 1, amount: paymentDirection * totalEur },
    ],
    actions: { checkAvailability: true, allowWebhooks: true },
  };
  const created = await beds24Json(fetchImpl, `${BEDS24_API}/bookings`, {
    method: "POST",
    headers: { token, "Content-Type": "application/json" },
    body: JSON.stringify([payload]),
  }, "beds24_create");
  const accepted = Array.isArray(created) && created[0]?.success === true;
  const after = bookingRows(await beds24Json(fetchImpl, lookupUrl, { method: "GET", headers: { token } }, "beds24_lookup"));
  const saved = after.find((row) => row && row.apiReference === reference);
  if (!saved) throw new Error(accepted ? "beds24_booking_unreadable" : "beds24_mutation_uncertain");
  return { created: true, bookingId: saved.id, apiReference: reference };
}

export async function cancelDirectBeds24Booking(stripeSessionId, { fetchImpl = fetch } = {}) {
  if (!SESSION_ID.test(stripeSessionId || "")) throw new Error("invalid_session");
  const token = await beds24Access(fetchImpl);
  const lookupUrl = bookingLookupUrl(stripeSessionId);
  const existing = matchingBooking(bookingRows(await beds24Json(fetchImpl, lookupUrl, { method: "GET", headers: { token } }, "beds24_lookup")), stripeSessionId);
  if (!existing?.id) throw new Error("beds24_booking_missing");
  if (String(existing.status || "").toLowerCase() === "cancelled") return { bookingId: existing.id, cancelled: true, already: true };
  await beds24Json(fetchImpl, `${BEDS24_API}/bookings`, {
    method: "POST",
    headers: { token, "Content-Type": "application/json" },
    body: JSON.stringify([{ id: existing.id, status: "cancelled" }]),
  }, "beds24_cancel");
  const saved = matchingBooking(bookingRows(await beds24Json(fetchImpl, lookupUrl, { method: "GET", headers: { token } }, "beds24_lookup")), stripeSessionId);
  if (!saved || String(saved.status || "").toLowerCase() !== "cancelled") throw new Error("beds24_cancel_uncertain");
  return { bookingId: saved.id, cancelled: true, already: false };
}

function policyNoteFromMetadata(sessionId, metadata) {
  const until = metadata.free_cancel_until_utc;
  if (typeof until !== "string" || !until) return "";
  const hour = /^\d{1,2}$/.test(metadata.checkin_hour_madrid || "") ? String(metadata.checkin_hour_madrid).padStart(2, "0") : "15";
  return beds24PolicyNote(sessionId, until, Number(hour));
}

export function bookingInputFromSession(session) {
  const metadata = session?.metadata || {};
  if (session?.payment_status !== "paid" || metadata.source !== SOURCE) return null;
  const paymentIntent = typeof session.payment_intent === "string"
    ? session.payment_intent
    : session.payment_intent?.id || "";
  return {
    stripeSessionId: session.id,
    paymentIntentId: paymentIntent,
    roomId: metadata.roomId,
    checkIn: metadata.checkIn,
    checkOut: metadata.checkOut,
    adults: Number(metadata.adults),
    children: Number(metadata.children),
    firstName: metadata.firstName,
    lastName: metadata.lastName,
    email: metadata.email,
    phone: metadata.phone,
    totalEur: Number(metadata.totalEur),
    policyNote: policyNoteFromMetadata(session.id, metadata),
  };
}

export function publicSessionSummary(session) {
  const metadata = session?.metadata || {};
  if (metadata.source !== SOURCE || !SESSION_ID.test(session.id || "")) throw new Error("invalid_session");
  const room = ROOMS[metadata.roomId] || null;
  const paymentIntent = typeof session.payment_intent === "string"
    ? session.payment_intent
    : session.payment_intent?.id || null;
  return {
    sessionId: session.id,
    paymentStatus: session.payment_status || "unpaid",
    paymentIntent,
    roomId: metadata.roomId || null,
    roomName: room?.name || null,
    checkIn: metadata.checkIn || null,
    checkOut: metadata.checkOut || null,
    adults: metadata.adults || null,
    children: metadata.children || null,
    totalEur: metadata.totalEur || null,
    currency: "EUR",
    freeCancelUntilUtc: metadata.free_cancel_until_utc || null,
    freeCancelUntilHumanMadrid: metadata.free_cancel_until_utc ? formatMadridHuman(metadata.free_cancel_until_utc) : null,
    nonRefundableAtBooking: metadata.non_refundable_at_booking === "true",
    policyVersion: metadata.policy_version || null,
  };
}

export function stripeSecret() {
  return envValue("STRIPE_SECRET_KEY", "ELCID_STRIPE_SECRET_KEY") || "";
}

export function webhookSecret() {
  return envValue("STRIPE_WEBHOOK_SECRET", "ELCID_STRIPE_WEBHOOK_SECRET") || "";
}
