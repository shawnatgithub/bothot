import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BotDetailJsonLd,
  HomeJsonLd,
  buildDetailJsonLd,
  buildHomeJsonLd,
  serializeJsonLd,
} from '@/components/public/structured-data';
import { botDetailFixture } from '../../fixtures/bot-detail';
import { botItem } from '../../e2e/fixtures/leaderboard';

const detail = botDetailFixture({
  categories: [{ key: 'office', name: 'Office Assistant' }],
  summary: 'A summary with </script><script>alert(1)</script> and \u2028 separators.',
});

describe('detail JSON-LD', () => {
  it('emits only SoftwareApplication and BreadcrumbList with factual fields', () => {
    const data = buildDetailJsonLd(detail, 'zh', new URL('https://bothot.test'));
    expect(data.map((entry) => entry['@type'])).toEqual(['SoftwareApplication', 'BreadcrumbList']);
    expect(data[0]).toEqual({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'Example Bot',
      url: 'https://x.ai/bot/example',
      description: detail.summary,
      applicationCategory: 'Office Assistant',
      operatingSystem: 'Web',
    });
    expect(data[1]).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'BotHot', item: 'https://bothot.test/zh/' },
        { '@type': 'ListItem', position: 2, name: 'Example Bot', item: 'https://bothot.test/zh/bots/example-bot' },
      ],
    });
    expect(JSON.stringify(data)).not.toMatch(/AggregateRating|Review|ratingValue|reviewCount/);
  });

  it('escapes script closers and JavaScript line separators without changing parsed values', () => {
    const serialized = serializeJsonLd(buildDetailJsonLd(detail, 'en', 'https://bothot.test'));
    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('\u2028');
    expect(serialized).not.toContain('\u2029');
    expect(serialized).toContain('\\u003c/script>');
    expect(JSON.parse(serialized)[0].description).toBe(detail.summary);
  });

  it('uses a neutral schema category when no public category exists', () => {
    const data = buildDetailJsonLd({ ...detail, categories: [] }, 'en', 'https://bothot.test');
    expect(data[0].applicationCategory).toBe('OtherApplication');
  });

  it('renders one injection-safe JSON-LD script', () => {
    const markup = renderToStaticMarkup(
      createElement(BotDetailJsonLd, { detail, locale: 'en', siteUrl: 'https://bothot.test' }),
    );

    expect(markup).toMatch(/^<script type="application\/ld\+json">/);
    expect(markup).not.toContain('</script><script>alert(1)');
    expect(markup).toContain('\\u003c/script>');
  });
});

const homeItems = [
  botItem('alpha', 1),
  botItem('bravo', 2),
  botItem('charlie', 3),
];

describe('home JSON-LD', () => {
  it('emits Organization, WebSite with SearchAction, and the leaderboard ItemList', () => {
    const data = buildHomeJsonLd({
      locale: 'en',
      siteUrl: 'https://bothot.test',
      items: homeItems,
      total: 1995,
    });

    expect(data.map((entry) => entry['@type'])).toEqual(['Organization', 'WebSite', 'ItemList']);
    expect(data[0]).toMatchObject({
      '@type': 'Organization',
      name: 'BotHot',
      url: 'https://bothot.test/en/',
    });
    expect(data[1]).toMatchObject({
      '@type': 'WebSite',
      url: 'https://bothot.test/en/',
      inLanguage: ['en', 'zh'],
      potentialAction: {
        '@type': 'SearchAction',
        target: 'https://bothot.test/en/leaderboard?q={search_term_string}',
        'query-input': 'required name=search_term_string',
      },
    });
    expect(data[2]).toMatchObject({
      '@type': 'ItemList',
      numberOfItems: 1995,
      itemListElement: [1, 2, 3].map((position) => ({
        '@type': 'ListItem',
        position,
        name: homeItems[position - 1].name,
        url: `https://bothot.test/en/bots/${homeItems[position - 1].slug}`,
      })),
    });
  });

  it('localizes every emitted URL and keeps folded high-risk bots unranked', () => {
    const data = buildHomeJsonLd({
      locale: 'zh',
      siteUrl: new URL('https://bothot.test'),
      items: [botItem('ghost', null, 'red'), botItem('alpha', 1), botItem('bravo', 2)],
      total: 2,
    });

    expect(JSON.stringify(data)).toContain('https://bothot.test/zh/leaderboard?q=');
    expect(JSON.stringify(data)).not.toContain('https://bothot.test/en/');
    expect(data[2].itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Bot alpha', url: 'https://bothot.test/zh/bots/alpha' },
      { '@type': 'ListItem', position: 2, name: 'Bot bravo', url: 'https://bothot.test/zh/bots/bravo' },
    ]);
  });

  it('stays descriptive instead of guaranteeing safety', () => {
    const serialized = serializeJsonLd(buildHomeJsonLd({
      locale: 'en',
      siteUrl: 'https://bothot.test',
      items: [botItem('evil', null, 'red')],
      total: 0,
    }));

    expect(serialized).not.toMatch(/Verified|Safe|认证|安全保证/);
    expect(JSON.parse(serialized)[2].itemListElement).toEqual([]);
  });

  it('escapes bot-supplied markup in the rendered script', () => {
    const markup = renderToStaticMarkup(createElement(HomeJsonLd, {
      locale: 'en',
      siteUrl: 'https://bothot.test',
      items: [{ ...botItem('x', 1), name: '</script><script>alert(1)</script>' }],
      total: 1,
    }));

    expect(markup).toMatch(/^<script type="application\/ld\+json">/);
    expect(markup).not.toContain('</script><script>alert(1)');
    expect(markup).toContain('\\u003c/script>');
  });
});
