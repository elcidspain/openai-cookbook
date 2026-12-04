import { timingSafeEqual } from "node:crypto";
import Stripe from "stripe";
import { refundEligibility } from "../direct/booking-policy.mjs";
import { cancelDirectBeds24Booking, stripeSecret } from "../direct/beds24.mjs";

const SESSION_ID = /^cs_(?:test|live)_[A-Za-z0-9]+$/;

function send(res, status, body) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.status(status).json(body);
}

function adminAuthorized(req) {
  const secret = process.env.ADMIN_API_SECRET;
  if (typeof secret !== "string" || secret.length < 16) return "missing";
  const header = req.headers?.authorization || req.headers?.Authorization || "";
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return "rejected";
  const supplied = Buffer.from(match[1]);
  const expected = Buffer.from(secret);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return "rejected";
  return "ok";
}

function alreadyRefunded(error) {
  return Boolean(error && typeof error === "object" && error.code === "charge_already_refunded");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "method_not_allowed" });
  }
  const auth = adminAuthorized(req);
  if (auth === "missing") return send(res, 503, { error: "cancel_unconfigured" });
  if (auth === "rejected") return send(res, 401, { error: "unauthorized" });
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  if (!SESSION_ID.test(sessionId)) return send(res, 400, { error: "invalid_session" });
  const force = body.force === true;
  const key = stripeSecret();
  if (!key) return send(res, 503, { error: "checkout_unconfigured" });
  const stripe = new Stripe(key);
  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId);
  } catch {
    return send(res, 502, { error: "session_unavailable" });
  }
  if (session.metadata?.source !== "elcid_direct_stripe") return send(res, 404, { error: "invalid_session" });
  if (session.payment_status !== "paid") return send(res, 409, { error: "not_paid" });
  const decision = refundEligibility(new Date(), session.metadata.free_cancel_until_utc, force);
  if (!decision.eligible) {
    return send(res, 403, { eligible: false, reason: decision.reason, freeCancelUntil: decision.freeCancelUntil });
  }
  const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntent) return send(res, 409, { error: "payment_intent_missing" });
  let refundId = null;
  try {
    const refund = await stripe.refunds.create(
      { payment_intent: paymentIntent },
      { idempotencyKey: `elcid_direct_refund_${session.id}` },
    );
    refundId = refund.id;
  } catch (error) {
    if (!alreadyRefunded(error)) return send(res, 502, { error: "refund_failed" });
  }
  try {
    const booking = await cancelDirectBeds24Booking(session.id);
    return send(res, 200, { eligible: true, refunded: true, refundId, bookingId: booking.bookingId, cancelled: true });
  } catch {
    return send(res, 500, { error: "beds24_cancel_failed", refunded: true, refundId });
  }
}
