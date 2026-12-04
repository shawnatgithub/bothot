import { describe, expect, it } from 'vitest';
import { OFFICIAL_FEEDS } from '@/lib/news/contracts';
import { NewsCollectionError, parseOfficialFeed } from '@/lib/news/parser';
import { ATOM_FEED, RDF_FEED, RSS_FEED } from '../../fixtures/news';

const openAI = OFFICIAL_FEEDS.find((source) => source.id === 'openai')!;
const github = OFFICIAL_FEEDS.find((source) => source.id === 'github')!;

describe('official RSS parsing', () => {
  it('normalizes namespaced RSS fields and strips source markup', () => {
    const items = parseOfficialFeed(RSS_FEED, openAI);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'New agent automation toolkit',
      summary: 'OpenAI introduces agent automation & reusable workflows.',
      sourceName: 'OpenAI',
      sourceUrl: 'https://openai.com/',
      canonicalUrl: 'https://openai.com/news/agent-automation/',
      articleUrl: 'https://openai.com/news/agent-automation/',
      publishedAt: '2026-11-23T10:00:00.000Z',
      language: 'en',
    });
    expect(items[0].id).toMatch(/^news_/);
    expect(JSON.stringify(items)).not.toContain('<script>');
    expect(JSON.stringify(items)).not.toContain('private');
    expect(JSON.stringify(items)).not.toContain('utm_source');
  });

  it('ignores entries with missing or invalid required fields', () => {
    const xml = `<rss><channel>
      <item><title>AI agent</title><link>https://openai.com/news/missing-date/</link></item>
      <item><title>AI agent</title><link>javascript:alert(1)</link><pubDate>Mon, 23 Nov 2026 10:00:00 GMT</pubDate></item>
      <item><link>https://openai.com/news/missing-title/</link><pubDate>Mon, 23 Nov 2026 10:00:00 GMT</pubDate></item>
      <item><title>AI agent</title><link>https://openai.com/news/bad-date/</link><pubDate>not-a-date</pubDate></item>
    </channel></rss>`;

    expect(parseOfficialFeed(xml, openAI)).toEqual([]);
  });

  it('deduplicates tracking variants and repeated normalized titles within a source', () => {
    const xml = `<rss><channel>
      <item><title>AI agent launch</title><link>https://openai.com/news/agent/?utm_source=one</link><pubDate>Mon, 23 Nov 2026 10:00:00 GMT</pubDate></item>
      <item><title>AI agent launch</title><link>https://openai.com/news/agent/?utm_source=two</link><pubDate>Mon, 23 Nov 2026 11:00:00 GMT</pubDate></item>
      <item><title> AI   AGENT launch </title><link>https://openai.com/news/agent-two/</link><pubDate>Mon, 23 Nov 2026 12:00:00 GMT</pubDate></item>
    </channel></rss>`;

    const items = parseOfficialFeed(xml, openAI);

    expect(items).toHaveLength(1);
    expect(items[0].canonicalUrl).toBe('https://openai.com/news/agent/');
  });
});

describe('official Atom and RDF parsing', () => {
  it('resolves relative Atom links, honors alternate rel, and preserves update time', () => {
    const items = parseOfficialFeed(ATOM_FEED, github);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'GitHub Copilot agent update',
      summary: 'GitHub adds agent workflows for Copilot.',
      sourceName: 'GitHub Changelog',
      sourceUrl: 'https://github.blog/changelog/',
      canonicalUrl: 'https://github.blog/changelog/2026-11-23-github-copilot-agent/',
      articleUrl: 'https://github.blog/changelog/2026-11-23-github-copilot-agent/',
      publishedAt: '2026-11-23T08:30:00.000Z',
      updatedAt: '2026-11-23T09:45:00.000Z',
      language: 'en',
    });
    expect(JSON.stringify(items)).not.toContain('utm_campaign');
    expect(JSON.stringify(items)).not.toContain('.secret');
  });

  it('parses RDF RSS 1.0 dates and languages after removing namespaces', () => {
    const items = parseOfficialFeed(RDF_FEED, openAI);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'Automation research notes',
      canonicalUrl: 'https://openai.com/news/automation-research/',
      publishedAt: '2026-11-22T12:00:00.000Z',
      language: 'en',
    });
  });

  it('filters irrelevant entries and uses the source language fallback', () => {
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry>
      <title>Office snacks</title><link href="https://github.blog/snacks/"/>
      <published>2026-11-23T08:30:00Z</published><summary>Snacks.</summary>
    </entry></feed>`;

    expect(parseOfficialFeed(xml, github)).toEqual([]);
  });
});

describe('official feed XML safety', () => {
  it.each([
    '<html><body>not a feed</body></html>',
    '<rss><channel><item></rss>',
    '<!DOCTYPE rss [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss><channel>&xxe;</channel></rss>',
  ])('rejects invalid or unsafe XML before producing items', (xml) => {
    expect(() => parseOfficialFeed(xml, openAI)).toThrowError(NewsCollectionError);
    try {
      parseOfficialFeed(xml, openAI);
    } catch (error) {
      expect(error).toMatchObject({ code: 'invalid_xml' });
    }
  });

  it('accepts harmless DOCTYPE prologs used by real-world feeds', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE rss PUBLIC "-//Netscape Communications//DTD RSS 0.91//EN" "http://my.netscape.com/publish/formats/rss-0.91.dtd">
${RSS_FEED.replace(/^<\?xml[^>]*\?>\s*/, '')}`;
    expect(parseOfficialFeed(xml, openAI)).toHaveLength(1);
  });
});
