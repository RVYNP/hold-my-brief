// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { findPhraseRange, normalizeQuery } from '../src/text-match';

describe('text-match DOM phrase finder', () => {
  it('normalizes whitespace, curly quotes, ligatures, and soft hyphens', () => {
    expect(normalizeQuery('“Stratos\u00AD   cheat” — ﬁnal')).toBe('"stratos cheat" - final');
  });

  it('finds phrases spanning inline markup without mutating the DOM', () => {
    const div = document.createElement('div');
    div.innerHTML = '<p>Use <strong>token <code>refresh</code></strong> rotation on every request.</p>';
    const range = findPhraseRange(div, 'token refresh rotation');
    expect(range).not.toBeNull();
    expect(range!.toString()).toBe('token refresh rotation');
    expect(div.querySelectorAll('mark').length).toBe(0);
  });

  it('falls back to punctuation-stripped matching for OCR/code drift', () => {
    const div = document.createElement('div');
    div.innerHTML = '<p>Press <code>X, Y, Z, Y, X</code> on mode select.</p>';
    const range = findPhraseRange(div, 'X Y Z Y X on mode select');
    expect(range).not.toBeNull();
    expect(range!.toString()).toBe('X, Y, Z, Y, X on mode select');
  });
});
