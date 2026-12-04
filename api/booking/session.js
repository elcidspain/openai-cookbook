import Stripe from "stripe";
import { publicSessionSummary, stripeSecret } from "../direct/beds24.mjs";

const SESSION_ID = /^cs_(?:test|live)_[A-Za-z0-9]+$/;

function send(res, status, body) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "method_not_allowed" });
  }
  const sessionId = String(req.query?.session_id || "");
  if (!SESSION_ID.test(sessionId)) return send(res, 400, { error: "invalid_session" });
  const key = stripeSecret();
  if (!key) return send(res, 503, { error: "checkout_unconfigured" });
  try {
    const session = await new Stripe(key).checkout.sessions.retrieve(sessionId);
    return send(res, 200, publicSessionSummary(session));
  } catch (error) {
    const code = error instanceof Error ? error.message : "session_unavailable";
    if (code === "invalid_session") return send(res, 404, { error: "invalid_session" });
    return send(res, 502, { error: "session_unavailable" });
  }
}
