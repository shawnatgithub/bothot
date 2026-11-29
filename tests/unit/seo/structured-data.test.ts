import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BotDetailJsonLd,
  buildDetailJsonLd,
  serializeJsonLd,
} from '@/components/public/structured-data';
import { botDetailFixture } from '../../fixtures/bot-detail';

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
