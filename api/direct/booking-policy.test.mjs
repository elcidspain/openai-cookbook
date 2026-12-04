import test from "node:test";
import assert from "node:assert/strict";
import { computeCancellationCutoff, parseCheckInHour, refundEligibility, stripeSubmitMessage } from "./booking-policy.mjs";

test("a stay more than 72 hours out keeps a full refund until 15:00 Madrid", () => {
  const policy = computeCancellationCutoff("2026-07-15", 15, new Date("2026-07-01T00:00:00.000Z"));
  assert.equal(policy.checkInMadridIso, "2026-07-15T15:00:00+02:00");
  assert.equal(policy.freeCancelUntilIso, "2026-07-12T13:00:00.000Z");
  assert.equal(policy.freeCancelUntilHumanMadrid, "12.07.2026 15:00 CEST");
  assert.equal(policy.nonRefundableAtBooking, false);
  assert.match(stripeSubmitMessage(policy), /12\.07\.2026 15:00 CEST/);
});

test("the free-cancel instant itself is still refundable", () => {
  const policy = computeCancellationCutoff("2026-07-15", 15, new Date("2026-07-12T13:00:00.000Z"));
  assert.equal(policy.nonRefundableAtBooking, false);
  assert.equal(refundEligibility(new Date("2026-07-12T13:00:00.000Z"), policy.freeCancelUntilIso).eligible, true);
});

test("one millisecond inside 72 hours is non-refundable", () => {
  const now = new Date("2026-07-12T13:00:00.001Z");
  const policy = computeCancellationCutoff("2026-07-15", 15, now);
  assert.equal(policy.nonRefundableAtBooking, true);
  assert.equal(stripeSubmitMessage(policy), "100% payment now. Non-refundable (check-in is within 72 hours).");
  const decision = refundEligibility(now, policy.freeCancelUntilIso);
  assert.equal(decision.eligible, false);
  assert.equal(decision.reason, "Within 72h non-refundable window");
  assert.equal(refundEligibility(now, policy.freeCancelUntilIso, true).eligible, true);
});

test("spring-forward keeps an exact 72-hour duration across CET and CEST", () => {
  const policy = computeCancellationCutoff("2026-03-29", 15, new Date("2026-03-01T00:00:00.000Z"));
  assert.equal(policy.checkInMadridIso, "2026-03-29T15:00:00+02:00");
  assert.equal(policy.freeCancelUntilIso, "2026-03-26T13:00:00.000Z");
  assert.equal(policy.freeCancelUntilHumanMadrid, "26.03.2026 14:00 CET");
});

test("autumn fallback keeps an exact 72-hour duration across CEST and CET", () => {
  const policy = computeCancellationCutoff("2026-10-25", 15, new Date("2026-10-01T00:00:00.000Z"));
  assert.equal(policy.checkInMadridIso, "2026-10-25T15:00:00+01:00");
  assert.equal(policy.freeCancelUntilIso, "2026-10-22T14:00:00.000Z");
  assert.equal(policy.freeCancelUntilHumanMadrid, "22.10.2026 16:00 CEST");
});

test("the default hour reads CHECKIN_HOUR_MADRID and falls back to 15", () => {
  const previous = process.env.CHECKIN_HOUR_MADRID;
  delete process.env.CHECKIN_HOUR_MADRID;
  try {
    assert.equal(parseCheckInHour(undefined), 15);
    assert.equal(computeCancellationCutoff("2027-01-15", undefined, new Date("2026-12-01T00:00:00.000Z")).checkInMadridIso, "2027-01-15T15:00:00+01:00");
    process.env.CHECKIN_HOUR_MADRID = "14";
    assert.equal(computeCancellationCutoff("2027-01-15", undefined, new Date("2026-12-01T00:00:00.000Z")).checkInMadridIso, "2027-01-15T14:00:00+01:00");
  } finally {
    if (previous === undefined) delete process.env.CHECKIN_HOUR_MADRID;
    else process.env.CHECKIN_HOUR_MADRID = previous;
  }
});
