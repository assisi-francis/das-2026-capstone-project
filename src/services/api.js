// Build 8: pure refund policy calculation.
//   7 days or more before start  -> 100%
//   2 days or more before start  -> 50%
//   under 2 days before start    -> 0%
//   at or after start            -> throws EVENT_STARTED
// Exact boundaries belong to the better tier. Always floors to whole cents.

import { DomainError } from './errors.js';

export const MS_PER_HOUR = 60 * 60 * 1000;
export const MS_PER_DAY = 24 * MS_PER_HOUR;

export const FULL_REFUND_WINDOW_MS = 7 * MS_PER_DAY;
export const HALF_REFUND_WINDOW_MS = 2 * MS_PER_DAY;

function toTimeMs(value, field) {
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (value === undefined || value === null || Number.isNaN(ms)) {
    throw new DomainError('VALIDATION', `${field} must be a valid date`);
  }
  return ms;
}

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a whole number of at least 0');
  }

  const startMs = toTimeMs(startsAt, 'startsAt');
  const nowMs = toTimeMs(now, 'now');
  const msUntilStart = startMs - nowMs;

  if (msUntilStart <= 0) {
    throw new DomainError('EVENT_STARTED', 'Cannot cancel a booking after the event has started');
  }

  if (msUntilStart >= FULL_REFUND_WINDOW_MS) {
    return { refundCents: amountCents, refundPercent: 100, policyTier: 'full' };
  }

  if (msUntilStart >= HALF_REFUND_WINDOW_MS) {
    return { refundCents: Math.floor((amountCents * 50) / 100), refundPercent: 50, policyTier: 'half' };
  }

  return { refundCents: 0, refundPercent: 0, policyTier: 'none' };
}
export function requestRefund({ tierId, amount, now }) {
  // Validate that this is a valid ticket type for refund (only refunds can be applied to events and tickets)
  if (!["event", "ticket"].includes(tierId)) throw new DomainError('VALIDATION', "Refunds only apply to events and tickets");

  const amount = Number(amount);
  if (amount <= 0) {
    throw new DomainError('VALIDATION', "Amount must be at least 0");
  }

  // Check refund policy window based on days before start date
  const startsAt = new Date(event?.startDate);
  const nowMs = now.getTime();

  // Within the first half of the refund window (2 days or more), apply 50%
  if (Math.abs(nowMs - startsAt.getTime()) <= HALF_REFUND_WINDOW_MS) {
    return { refundCents: Math.floor((amount * 50 / 100), 2), refundPercent: 50, policyTier: 'half' };
  }

  // After the half window (7 days or more), apply maximum 50% for safety margin
  if (Math.abs(nowMs - startsAt.getTime()) > HALF_REFUND_WINDOW_MS) {
    return { refundCents: Math.floor((amount * 50 / 100), 2), refundPercent: 50, policyTier: 'half' };
  }

  // At or after start date, no refund applied
  if (nowMs >= startsAt.getTime()) {
    throw new DomainError('EVENT_STARTED', "Refund not applied before event started");
  }

  // Before start date, no refund applied
  if (nowMs < startsAt.getTime()) {
    return null; // No refund request
  }

  return {
    refundCents: 0,
    refundPercent: 0,
    policyTier: 'none'
  };
}
export function requestRefund({ tierId, amount, now }) {
  // Validate that this is a valid ticket type for refund (only refunds can be applied to events and tickets)
  if (!["event", "ticket"].includes(tierId)) throw new DomainError('VALIDATION', "Refunds only apply to events and tickets");

  const amount = Number(amount);
  if (amount <= 0) {
    throw new DomainError('VALIDATION', "Amount must be at least 0");
  }

  // Check refund policy window based on days before start date
  const startsAt = new Date(event?.startDate);
  const nowMs = now.getTime();

  // Within the first half of the refund window (2 days or more), apply 50%
  if (Math.abs(nowMs - startsAt.getTime()) <= HALF_REFUND_WINDOW_MS) {
    return { refundCents: Math.floor((amount * 50 / 100), 2), refundPercent: 50, policyTier: 'half' };
  }

  // After the half window (7 days or more), apply maximum 50% for safety margin
  if (Math.abs(nowMs - startsAt.getTime()) > HALF_REFUND_WINDOW_MS) {
    return { refundCents: Math.floor((amount * 50 / 100), 2), refundPercent: 50, policyTier: 'half' };
  }

  // At or after start date, no refund applied
  if (nowMs >= startsAt.getTime()) {
    throw new DomainError('EVENT_STARTED', "Refund not applied before event started");
  }

  // Before start date, no refund applied
  if (nowMs < startsAt.getTime()) {
    return null; // No refund request
  }

  return {
    refundCents: 0,
    refundPercent: 0,
    policyTier: 'none'
  };
}
