import { describe, expect, it } from 'vitest';
import { normalizeBotUrl } from '../../src/lib/normalize';

describe('normalizeBotUrl', () => {
  it('forces HTTPS and lowercases the hostname', () => {
    expect(normalizeBotUrl('http://X.AI/Bot/Alpha')).toEqual({
      officialUrl: 'https://x.ai/Bot/Alpha',
      canonicalKey: 'x.ai/Bot/Alpha',
    });
  });

  it('removes query parameters and fragments', () => {
    expect(normalizeBotUrl('https://x.ai/bot/alpha?utm_source=test#install')).toEqual({
      officialUrl: 'https://x.ai/bot/alpha',
      canonicalKey: 'x.ai/bot/alpha',
    });
  });

  it('removes trailing slashes from non-root paths', () => {
    expect(normalizeBotUrl('https://x.ai/bot/alpha///')).toEqual({
      officialUrl: 'https://x.ai/bot/alpha',
      canonicalKey: 'x.ai/bot/alpha',
    });
  });

  it('keeps the root slash and removes the default HTTP port', () => {
    expect(normalizeBotUrl('http://x.ai:80/')).toEqual({
      officialUrl: 'https://x.ai/',
      canonicalKey: 'x.ai/',
    });
  });

  it('preserves a non-default port in the URL and canonical key', () => {
    expect(normalizeBotUrl('http://x.ai:8080/bot/alpha')).toEqual({
      officialUrl: 'https://x.ai:8080/bot/alpha',
      canonicalKey: 'x.ai:8080/bot/alpha',
    });
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeBotUrl('  https://x.ai/bot/alpha  ')).toEqual({
      officialUrl: 'https://x.ai/bot/alpha',
      canonicalKey: 'x.ai/bot/alpha',
    });
  });

  it('preserves path case', () => {
    expect(normalizeBotUrl('https://x.ai/Bot/Alpha')).toEqual({
      officialUrl: 'https://x.ai/Bot/Alpha',
      canonicalKey: 'x.ai/Bot/Alpha',
    });
  });

  it.each(['', 'x.ai/bot/alpha', 'https://'])('rejects invalid URL %j', (input) => {
    expect(() => normalizeBotUrl(input)).toThrow('Invalid bot URL');
  });

  it.each(['ftp://x.ai/bot/alpha', 'javascript:alert(1)'])(
    'rejects unsupported protocol %j',
    (input) => {
      expect(() => normalizeBotUrl(input)).toThrow('Only HTTP(S) bot URLs are supported');
    },
  );

  it('rejects embedded credentials', () => {
    expect(() => normalizeBotUrl('https://user:password@x.ai/bot/alpha')).toThrow(
      'Bot URLs must not contain credentials',
    );
  });
});
