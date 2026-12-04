import { describe, expect, it } from 'vitest';
import {
  OfficialNewsItemSchema,
} from '@/lib/news/contracts';
import {
  canonicalizeNewsUrl,
  cleanSourceText,
  createNewsId,
  dedupeNewsItems,
  deriveSummary,
  isDuplicateSummary,
  isNoiseNewsTitle,
  isRelevantNews,
  mergeNewsItems,
  normalizeLanguage,
  sortNewsItems,
} from '@/lib/news/normalize';
import { newsItem, newsTestId } from '../../fixtures/news';

describe('official news text normalization', () => {
  it('removes source markup, script/style bodies, controls, and excess whitespace', () => {
    expect(cleanSourceText(
      '<style>.hidden{display:none}</style><p>Agents &amp; automation</p>'
      + '<script>alert("private")</script>\n\u0000 for\tteams&nbsp;now.',
    )).toBe('Agents & automation for teams now.');
  });

  it('removes entity-encoded script and style bodies before deriving public text', () => {
    expect(cleanSourceText(
      '&lt;style&gt;.hidden{display:none}&lt;/style&gt;'
      + '&lt;p&gt;Agents &amp;amp; automation&lt;/p&gt;'
      + '&lt;script&gt;alert(1)&lt;/script&gt;',
    )).toBe('Agents &amp; automation');
  });

  it('decodes numeric entities without creating invalid Unicode', () => {
    expect(cleanSourceText('AI &#38; automation &#x1F916;')).toBe('AI & automation 🤖');
    expect(cleanSourceText('bad &#99999999; text')).toBe('bad text');
  });

  it('derives a concise summary only from source text', () => {
    expect(deriveSummary('Agent automation improves reusable workflows for teams', 20))
      .toBe('Agent automation…');
    expect(deriveSummary('Short source summary', 20)).toBe('Short source summary');
    expect(deriveSummary('   ', 20)).toBe('');
  });
});

describe('official news URL and language normalization', () => {
  it('removes fragments and tracking parameters while preserving meaningful query values', () => {
    expect(canonicalizeNewsUrl(
      'https://OpenAI.com:443/news/agent/?z=9&utm_source=rss&a=2&fbclid=private#top',
    )).toBe('https://openai.com/news/agent/?a=2&z=9');
  });

  it.each([
    'javascript:alert(1)',
    'http://openai.com/news/agent/',
    'https://user:secret@openai.com/news/agent/',
    'not a url',
  ])('rejects an unsafe article URL: %s', (value) => {
    expect(canonicalizeNewsUrl(value)).toBeNull();
  });

  it('normalizes source language tags and uses a known source fallback', () => {
    expect(normalizeLanguage(' EN-us ')).toBe('en-US');
    expect(normalizeLanguage('invalid_language', 'en')).toBe('en');
    expect(normalizeLanguage(undefined, 'en')).toBe('en');
  });

  it('matches explicit Bots, Agents, AI, and automation terms without broad single-letter matches', () => {
    expect(isRelevantNews('New AI agent', 'Automation workflows')).toBe(true);
    expect(isRelevantNews('Copilot update', 'LLM tools')).toBe(true);
    expect(isRelevantNews('Community said hello', 'Cookie recipes and office snacks')).toBe(false);
    expect(isRelevantNews('X', 'Y')).toBe(false);
  });
});

describe('official news deduplication and retention', () => {
  it('creates a stable ID from the canonical URL', () => {
    const first = createNewsId('https://openai.com/news/agent/');
    const second = createNewsId('https://openai.com/news/agent/?utm_source=rss#top');

    expect(first).toBe(second);
    expect(first).toMatch(/^news_[A-Za-z0-9_-]{16,64}$/);
  });

  it('deduplicates canonical URLs before same-source normalized titles', () => {
    const first = newsItem();
    const trackingCopy = newsItem({
      id: newsTestId('tracking-copy'),
      canonicalUrl: 'https://openai.com/news/agent-automation/?utm_source=feed',
      articleUrl: 'https://openai.com/news/agent-automation/?utm_source=feed',
    });
    const sameTitle = newsItem({
      id: newsTestId('same-title'),
      canonicalUrl: 'https://openai.com/news/another-agent-story/',
      articleUrl: 'https://openai.com/news/another-agent-story/',
      title: '  NEW   AGENT AUTOMATION TOOLS ',
    });
    const otherSource = newsItem({
      id: newsTestId('other-source'),
      sourceName: 'GitHub',
      sourceUrl: 'https://github.blog/',
      canonicalUrl: 'https://github.blog/changelog/agent-automation/',
      articleUrl: 'https://github.blog/changelog/agent-automation/',
    });

    expect(dedupeNewsItems([first, trackingCopy, sameTitle, otherSource]))
      .toEqual([first, otherSource]);
  });

  it('sorts by real publication time and keeps the newest 100 items', () => {
    const items = Array.from({ length: 105 }, (_, index) => newsItem({
      id: newsTestId(`retention-${index}`),
      canonicalUrl: `https://openai.com/news/agent-${index}/`,
      articleUrl: `https://openai.com/news/agent-${index}/`,
      title: `Agent automation update ${index}`,
      publishedAt: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
    }));

    const merged = mergeNewsItems(items.slice(0, 100), items.slice(100));

    expect(merged).toHaveLength(100);
    expect(merged[0].canonicalUrl).toBe('https://openai.com/news/agent-104/');
    expect(merged.at(-1)?.canonicalUrl).toBe('https://openai.com/news/agent-5/');
    expect(sortNewsItems([items[2], items[0], items[1]])).toEqual([items[2], items[1], items[0]]);
  });
});

describe('official news stored DTO validation', () => {
  it('accepts only normalized public fields', () => {
    expect(OfficialNewsItemSchema.parse(newsItem())).toEqual(newsItem());
    expect(OfficialNewsItemSchema.safeParse({
      ...newsItem(),
      imageUrl: 'https://cdn.openai.com/cover.png',
      author: 'OpenAI team',
    }).success).toBe(true);
  });

  it.each([
    { raw_storage_key: 'raw/private/feed.xml' },
    { rawXml: '<rss>private</rss>' },
    { articleBody: '<p>private article body</p>' },
    { credentials: 'Bearer private' },
  ])('rejects private or raw fields: %j', (extra) => {
    expect(OfficialNewsItemSchema.safeParse({ ...newsItem(), ...extra }).success).toBe(false);
  });

  it('rejects malformed dates, languages, and URLs', () => {
    expect(OfficialNewsItemSchema.safeParse(newsItem({ publishedAt: 'yesterday' })).success).toBe(false);
    expect(OfficialNewsItemSchema.safeParse(newsItem({ language: 'invalid_language' })).success).toBe(false);
    expect(OfficialNewsItemSchema.safeParse(newsItem({ articleUrl: 'javascript:alert(1)' })).success).toBe(false);
  });
});

describe('summary deduplication (audit P1)', () => {
  it('flags summaries identical or near-identical to the title', () => {
    expect(isDuplicateSummary('Cyber Monday deals', 'Cyber Monday deals')).toBe(true);
    expect(isDuplicateSummary('Cyber Monday deals', 'cyber-monday  deals!')).toBe(true);
    expect(isDuplicateSummary('Cyber Monday deals', 'Cyber Monday deals live blog')).toBe(true);
    expect(isDuplicateSummary('Cyber Monday deals', 'Retailers slash prices for Cyber Monday')).toBe(false);
    expect(isDuplicateSummary('Cyber Monday deals', '')).toBe(false);
  });
});

describe('noise title filter (audit P1)', () => {
  it('rejects quiz, sponsored, promoted, and advertorial headlines', () => {
    expect(isNoiseNewsTitle('YourStory weekly quiz: AI agents edition')).toBe(true);
    expect(isNoiseNewsTitle('Sponsored: the future of work')).toBe(true);
    expect(isNoiseNewsTitle('Promoted content roundup')).toBe(true);
    expect(isNoiseNewsTitle('Agent automation toolkit ships v2')).toBe(false);
    expect(isNoiseNewsTitle('Automation stocks wobble after earnings')).toBe(false);
  });
});
