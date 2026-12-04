/** EL CID payment policy 100_prepay_72h_v1. Check-in is a Madrid civil time; the cutoff is exactly 72 hours earlier. */

export const POLICY_VERSION = "100_prepay_72h_v1";
export const DEFAULT_CHECKIN_HOUR = 15;
const MADRID = "Europe/Madrid";
const SEVENTY_TWO_HOURS_MS = 72 * 60 * 60 * 1000;

export function parseCheckInHour(raw) {
  if (raw === undefined || raw === "") return DEFAULT_CHECKIN_HOUR;
  if (!/^\d{1,2}$/.test(raw)) throw new Error("invalid_checkin_hour");
  const hour = Number(raw);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error("invalid_checkin_hour");
  return hour;
}

function defaultCheckInHour() {
  return parseCheckInHour(process.env.CHECKIN_HOUR_MADRID);
}

function assertIsoDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("invalid_dates");
  const [year, month, day] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.toISOString().slice(0, 10) !== value) throw new Error("invalid_dates");
  return { year, month, day };
}

function zoneParts(date) {
  const bag = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone: MADRID,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date)) {
    if (part.type !== "literal") bag[part.type] = part.value;
  }
  return bag;
}

function madridOffsetMs(date) {
  const bag = zoneParts(date);
  const wall = Date.UTC(
    Number(bag.year),
    Number(bag.month) - 1,
    Number(bag.day),
    Number(bag.hour),
    Number(bag.minute),
    Number(bag.second),
  );
  return wall - date.getTime();
}

function madridLocalToUtc(year, month, day, hour) {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, 0, 0));
  const first = new Date(guess.getTime() - madridOffsetMs(guess));
  return new Date(guess.getTime() - madridOffsetMs(first));
}

function offsetLabel(offsetMs) {
  if (offsetMs === 60 * 60 * 1000) return "CET";
  if (offsetMs === 2 * 60 * 60 * 1000) return "CEST";
  const sign = offsetMs >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMs);
  const hours = String(Math.floor(abs / 3600000)).padStart(2, "0");
  const minutes = String(Math.floor((abs % 3600000) / 60000)).padStart(2, "0");
  return `UTC${sign}${hours}:${minutes}`;
}

function isoWithMadridOffset(date) {
  const bag = zoneParts(date);
  const offset = madridOffsetMs(date);
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const hours = String(Math.floor(abs / 3600000)).padStart(2, "0");
  const minutes = String(Math.floor((abs % 3600000) / 60000)).padStart(2, "0");
  return `${bag.year}-${bag.month}-${bag.day}T${bag.hour}:${bag.minute}:${bag.second}${sign}${hours}:${minutes}`;
}

export function formatMadridHuman(utcIso) {
  const date = new Date(utcIso);
  if (!Number.isFinite(date.getTime())) throw new Error("invalid_dates");
  const bag = zoneParts(date);
  return `${bag.day}.${bag.month}.${bag.year} ${bag.hour}:${bag.minute} ${offsetLabel(madridOffsetMs(date))}`;
}

export function computeCancellationCutoff(checkInDate, checkInHour = defaultCheckInHour(), now = new Date()) {
  if (!Number.isInteger(checkInHour) || checkInHour < 0 || checkInHour > 23) throw new Error("invalid_checkin_hour");
  const { year, month, day } = assertIsoDay(checkInDate);
  const checkIn = madridLocalToUtc(year, month, day, checkInHour);
  const cutoff = new Date(checkIn.getTime() - SEVENTY_TWO_HOURS_MS);
  const refundable = now.getTime() <= cutoff.getTime();
  return {
    checkInMadridIso: isoWithMadridOffset(checkIn),
    freeCancelUntilIso: cutoff.toISOString(),
    freeCancelUntilHumanMadrid: formatMadridHuman(cutoff.toISOString()),
    isCurrentlyRefundableNow: refundable,
    nonRefundableAtBooking: !refundable,
  };
}

export function stripeSubmitMessage(policy) {
  if (policy.nonRefundableAtBooking) return "100% payment now. Non-refundable (check-in is within 72 hours).";
  return `100% payment now. Free full refund until ${policy.freeCancelUntilHumanMadrid} (72h before check-in). Non-refundable after.`;
}

export function beds24PolicyNote(sessionId, freeCancelUntilUtc, checkInHour = DEFAULT_CHECKIN_HOUR) {
  const hour = String(checkInHour).padStart(2, "0");
  return `Paid 100% via Stripe (${sessionId}). Policy: Free refund until ${freeCancelUntilUtc} (72h before ${hour}:00 Europe/Madrid); non-refundable after.`;
}

export const A2A_PAYMENT_POLICY = "100% upfront via Stripe; free refund up to 72h before check-in (15:00 Europe/Madrid); non-refundable after.";

export function refundEligibility(now, freeCancelUntilUtc, force = false) {
  if (force === true) return { eligible: true };
  const until = typeof freeCancelUntilUtc === "string" ? Date.parse(freeCancelUntilUtc) : Number.NaN;
  if (!Number.isFinite(until) || now.getTime() > until) {
    return {
      eligible: false,
      reason: "Within 72h non-refundable window",
      freeCancelUntil: Number.isFinite(until) ? new Date(until).toISOString() : null,
    };
  }
  return { eligible: true };
}
