// Build 9: smoke test for the vendored QR encoder.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encodeQrMatrix } from '../public/js/qr.js';
import { signTicketToken } from '../src/lib/ticketToken.js';

describe('QR encoder', () => {
  it('encodes a signed ticket token into a square matrix with finder patterns', () => {
    const token = signTicketToken('LNJC86T4', 'ticket-secret-value-654321');
    const matrix = encodeQrMatrix(token);
    assert.ok(matrix.length >= 21);
    assert.equal(matrix.length, matrix[0].length);
    // Top-left 7x7 finder corners must be dark modules.
    assert.equal(matrix[0][0], true);
    assert.equal(matrix[0][6], true);
    assert.equal(matrix[6][0], true);
    assert.equal(matrix[6][6], true);
    assert.equal(matrix[3][3], true);
    // Deterministic output for identical input.
    assert.deepEqual(encodeQrMatrix(token), matrix);
  });
});
