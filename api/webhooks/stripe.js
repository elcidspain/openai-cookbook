import Stripe from "stripe";
import { bookingInputFromSession, createConfirmedBeds24Booking, stripeSecret, webhookSecret } from "../direct/beds24.mjs";

export const config = { api: { bodyParser: false } };

function send(res, status, body) {
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(status).json(body);
}

function rawBody(req, limit = 1048576) {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > limit) throw new Error("payload_too_large");
    return Promise.resolve(req.body);
  }
  if (typeof req.body === "string") {
    const buffer = Buffer.from(req.body);
    if (buffer.length > limit) throw new Error("payload_too_large");
    return Promise.resolve(buffer);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("payload_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "method_not_allowed" });
  }
  const key = stripeSecret();
  const secret = webhookSecret();
  if (!key || !secret) return send(res, 500, { error: "webhook_unconfigured" });
  let event;
  try {
    const raw = await rawBody(req);
    const signature = req.headers["stripe-signature"] || "";
    event = new Stripe(key).webhooks.constructEvent(raw, signature, secret);
  } catch (error) {
    const code = error instanceof Error && error.message === "payload_too_large" ? "payload_too_large" : "invalid_signature";
    return send(res, code === "payload_too_large" ? 413 : 400, { error: code });
  }
  if (event.type !== "checkout.session.completed") return send(res, 200, { received: true });
  const session = event.data.object;
  if (session.payment_status !== "paid") return send(res, 200, { received: true });
  const input = bookingInputFromSession(session);
  if (!input) return send(res, 200, { received: true });
  try {
    const booking = await createConfirmedBeds24Booking(input);
    return send(res, 200, { received: true, bookingId: booking.bookingId, created: booking.created });
  } catch (error) {
    console.error("beds24_booking_after_payment", JSON.stringify({
      sessionId: session.id,
      paymentIntent: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || null,
      propId: session.metadata?.propId || null,
      roomId: session.metadata?.roomId || null,
      checkIn: session.metadata?.checkIn || null,
      checkOut: session.metadata?.checkOut || null,
      adults: session.metadata?.adults || null,
      children: session.metadata?.children || null,
      totalEur: session.metadata?.totalEur || null,
      policyVersion: session.metadata?.policy_version || null,
      freeCancelUntilUtc: session.metadata?.free_cancel_until_utc || null,
      error: error instanceof Error ? error.message : "unknown",
    }));
    return send(res, 500, { error: "beds24_booking_failed" });
  }
}
