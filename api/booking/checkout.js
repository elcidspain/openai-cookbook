import Stripe from "stripe";
import { computeCancellationCutoff, parseCheckInHour, stripeSubmitMessage } from "../direct/booking-policy.mjs";
import { buildCheckoutSessionParams, getLiveQuote, readGuest, stripeSecret } from "../direct/beds24.mjs";

const CLIENT = new Set(["invalid_dates", "invalid_party", "long_stay", "invalid_room", "invalid_guest", "policy_not_accepted", "invalid_checkin_hour"]);

function send(res, status, body) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.status(status).json(body);
}

function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  throw new Error("invalid_stay");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "method_not_allowed" });
  }
  const origin = req.headers?.origin;
  if (origin) {
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const proto = req.headers["x-forwarded-proto"] || "https";
    if (host && origin !== `${proto}://${host}`) return send(res, 403, { error: "invalid_origin" });
  }
  try {
    const input = readBody(req);
    if (input.policyAccepted !== true) return send(res, 400, { error: "policy_not_accepted" });
    const guest = readGuest(input);
    const quote = await getLiveQuote(input);
    const room = quote.rooms.find((item) => item.roomId === String(input.roomId));
    if (!room?.bookable) return send(res, 409, { error: "unavailable" });
    const key = stripeSecret();
    if (!key) return send(res, 503, { error: "checkout_unconfigured" });
    const hour = parseCheckInHour(process.env.CHECKIN_HOUR_MADRID);
    const cutoff = computeCancellationCutoff(quote.checkIn, hour);
    const params = buildCheckoutSessionParams({
      room,
      stay: quote,
      guest,
      policy: {
        message: stripeSubmitMessage(cutoff),
        acceptedAt: new Date().toISOString(),
        freeCancelUntilIso: cutoff.freeCancelUntilIso,
        nonRefundableAtBooking: cutoff.nonRefundableAtBooking,
        checkInHour: hour,
      },
    });
    const session = await new Stripe(key).checkout.sessions.create(params);
    if (!session.url || !session.id) throw new Error("stripe_session_invalid");
    const checkout = new URL(session.url);
    if (checkout.protocol !== "https:" || checkout.hostname !== "checkout.stripe.com") throw new Error("stripe_session_invalid");
    return send(res, 200, { checkoutUrl: session.url, sessionId: session.id });
  } catch (error) {
    const code = error instanceof Error ? error.message : "checkout_unavailable";
    if (code === "unavailable") return send(res, 409, { error: "unavailable" });
    if (CLIENT.has(code) || code === "invalid_stay") return send(res, 400, { error: code === "invalid_stay" ? "invalid_stay" : code });
    if (code === "stripe_configuration_missing") return send(res, 503, { error: "checkout_unconfigured" });
    return send(res, 502, { error: "checkout_unavailable" });
  }
}
