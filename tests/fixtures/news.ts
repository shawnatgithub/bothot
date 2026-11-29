import { createHash } from 'node:crypto';
import type { OfficialNewsItem } from '@/lib/news/contracts';

export const NEWS_NOW = new Date('2026-11-24T12:00:00.000Z');

export function newsTestId(seed: string): string {
  return `news_${createHash('sha256').update(seed).digest('hex').slice(0, 55)}`;
}

export function newsItem(overrides: Partial<OfficialNewsItem> = {}): OfficialNewsItem {
  return {
    id: 'news_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG',
    canonicalUrl: 'https://openai.com/news/agent-automation/',
    title: 'New agent automation tools',
    summary: 'OpenAI describes new tools for agent automation.',
    sourceName: 'OpenAI',
    sourceUrl: 'https://openai.com/',
    articleUrl: 'https://openai.com/news/agent-automation/',
    publishedAt: '2026-11-23T10:00:00.000Z',
    language: 'en',
    ...overrides,
  };
}

export const RSS_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>OpenAI News</title>
    <link>https://openai.com/news/</link>
    <item>
      <title>New agent automation toolkit</title>
      <link>https://openai.com/news/agent-automation/?utm_source=rss&amp;utm_medium=feed#top</link>
      <description><![CDATA[<style>.hidden{display:none}</style><p>OpenAI introduces <strong>agent automation</strong> &amp; reusable workflows.</p><script>alert('private')</script>]]></description>
      <content:encoded><![CDATA[<p>Extra source text about AI agents.</p>]]></content:encoded>
      <pubDate>Mon, 23 Nov 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Community cookie recipes</title>
      <link>https://openai.com/news/cookie-recipes/</link>
      <description>A new cookie recipe.</description>
      <pubDate>Mon, 23 Nov 2026 09:00:00 GMT</pubDate>
    </item>
  </channel>
</rss>`;

export const ATOM_FEED = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">
  <title>GitHub Changelog</title>
  <link href="https://github.blog/changelog/" rel="alternate" />
  <entry>
    <title>GitHub Copilot agent update</title>
    <link href="/changelog/2026-11-23-github-copilot-agent/?utm_campaign=feed#changes" rel="alternate" />
    <link href="https://github.blog/changelog/2026-11-23-github-copilot-agent/" rel="self" />
    <published>2026-11-23T08:30:00Z</published>
    <updated>2026-11-23T09:45:00Z</updated>
    <summary type="html">&lt;style&gt;.secret{display:none}&lt;/style&gt;&lt;p&gt;GitHub adds agent workflows for Copilot.&lt;/p&gt;</summary>
  </entry>
  <entry>
    <title>Office snacks in the new kitchen</title>
    <link href="https://github.blog/changelog/office-snacks/" rel="alternate" />
    <published>2026-11-23T07:00:00Z</published>
    <summary>Snacks are available.</summary>
  </entry>
</feed>`;

export const RDF_FEED = `<rdf:RDF
  xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  xmlns="http://purl.org/rss/1.0/"
  xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>OpenAI News</title>
    <link>https://openai.com/news/</link>
  </channel>
  <item>
    <title>Automation research notes</title>
    <link>https://openai.com/news/automation-research/</link>
    <description>Research notes on automation and AI agents.</description>
    <dc:date>2026-11-22T12:00:00Z</dc:date>
    <dc:language>en</dc:language>
  </item>
</rdf:RDF>`;
