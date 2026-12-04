import { computeCancellationCutoff, parseCheckInHour, stripeSubmitMessage } from "../direct/booking-policy.mjs";
import { getLiveQuote } from "../direct/beds24.mjs";

const CLIENT = new Set(["invalid_dates", "invalid_party", "long_stay", "invalid_room", "invalid_checkin_hour"]);

function send(res, status, body) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.status(status).json(body);
}

function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  return {};
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "method_not_allowed" });
  }
  try {
    const input = readBody(req);
    const quote = await getLiveQuote(input);
    const hour = parseCheckInHour(process.env.CHECKIN_HOUR_MADRID);
    const policy = computeCancellationCutoff(quote.checkIn, hour);
    return send(res, 200, {
      property: "EL CID Country Club",
      propertyId: quote.propertyId,
      checkIn: quote.checkIn,
      checkOut: quote.checkOut,
      nights: quote.nights,
      adults: quote.adults,
      children: quote.children,
      currency: "EUR",
      rooms: quote.rooms,
      policy: {
        version: "100_prepay_72h_v1",
        checkInMadridIso: policy.checkInMadridIso,
        freeCancelUntilIso: policy.freeCancelUntilIso,
        freeCancelUntilHumanMadrid: policy.freeCancelUntilHumanMadrid,
        nonRefundableAtBooking: policy.nonRefundableAtBooking,
        message: stripeSubmitMessage(policy),
      },
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "quote_unavailable";
    if (CLIENT.has(code)) return send(res, 400, { error: code });
    return send(res, 502, { error: "quote_unavailable" });
  }
}
