// Build 8: refund policy boundary tests (S09).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund, MS_PER_DAY, MS_PER_HOUR } from '../src/domain/refundPolicy.js';

const START = new Date('2026-12-20T18:00:00.000Z');
const beforeStart = (ms) => new Date(START.getTime() - ms);

describe('refund policy', () => {
  it('gives 100% at 10 days and at the exact 7-day boundary', () => {
    assert.deepEqual(calculateRefund({ amountCents: 10000, startsAt: START, now: beforeStart(10 * MS_PER_DAY) }), {
      refundCents: 10000,
      refundPercent: 100,
      policyTier: 'full',
    });
    assert.deepEqual(calculateRefund({ amountCents: 10000, startsAt: START, now: beforeStart(7 * MS_PER_DAY) }), {
      refundCents: 10000,
      refundPercent: 100,
      policyTier: 'full',
    });
  });

  it('gives 50% at 6 days 23 hours, 3 days, and the exact 2-day boundary', () => {
    assert.deepEqual(
      calculateRefund({ amountCents: 10000, startsAt: START, now: beforeStart(6 * MS_PER_DAY + 23 * MS_PER_HOUR) }),
      { refundCents: 5000, refundPercent: 50, policyTier: 'half' },
    );
    assert.deepEqual(calculateRefund({ amountCents: 10000, startsAt: START, now: beforeStart(3 * MS_PER_DAY) }), {
      refundCents: 5000,
      refundPercent: 50,
      policyTier: 'half',
    });
    assert.deepEqual(calculateRefund({ amountCents: 10000, startsAt: START, now: beforeStart(2 * MS_PER_DAY) }), {
      refundCents: 5000,
      refundPercent: 50,
      policyTier: 'half',
    });
  });

  it('floors odd cents on 50% refunds', () => {
    const result = calculateRefund({ amountCents: 101, startsAt: START, now: beforeStart(3 * MS_PER_DAY) });
    assert.equal(result.refundCents, 50);
  });

  it('gives 0% at 1 day 23 hours and 1 day before start', () => {
    assert.deepEqual(
      calculateRefund({ amountCents: 10000, startsAt: START, now: beforeStart(1 * MS_PER_DAY + 23 * MS_PER_HOUR) }),
      { refundCents: 0, refundPercent: 0, policyTier: 'none' },
    );
    assert.deepEqual(calculateRefund({ amountCents: 10000, startsAt: START, now: beforeStart(1 * MS_PER_DAY) }), {
      refundCents: 0,
      refundPercent: 0,
      policyTier: 'none',
    });
  });

  it('throws EVENT_STARTED at or after the event start time', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 10000, startsAt: START, now: START }),
      (err) => err.code === 'EVENT_STARTED',
    );
    assert.throws(
      () => calculateRefund({ amountCents: 10000, startsAt: START, now: new Date(START.getTime() + 1000) }),
      (err) => err.code === 'EVENT_STARTED',
    );
  });

  it('rejects invalid amounts and dates with VALIDATION', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 10.5, startsAt: START, now: beforeStart(MS_PER_DAY) }),
      (err) => err.code === 'VALIDATION',
    );
    assert.throws(
      () => calculateRefund({ amountCents: 100, startsAt: 'not-a-date', now: beforeStart(MS_PER_DAY) }),
      (err) => err.code === 'VALIDATION',
    );
  });
});
