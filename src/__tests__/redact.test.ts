import { describe, expect, it } from 'vitest';
import { REDACTED, redactValue } from '../redact.js';

describe('redactValue', () => {
  it('preserves pagination cursors but still redacts credential keys', () => {
    expect(redactValue({ next_page_token: 'abc123', access_token: 'secret-value', contacts: [] })).toEqual({
      next_page_token: 'abc123',
      access_token: REDACTED,
      contacts: [],
    });
  });
});
