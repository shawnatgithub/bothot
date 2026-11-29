import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INDEXABLE_ROBOTS,
  NO_INDEX_ROBOTS,
} from '@/components/public/seo-url';
import { buildDetailMetadata } from '@/components/public/bot-detail/detail-metadata';

afterEach(() => vi.unstubAllEnvs());

describe('buildDetailMetadata', () => {
  it('builds absolute self-canonical bilingual metadata for an indexable detail', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    const metadata = buildDetailMetadata({
      locale: 'zh',
      pathname: '/bots/example-bot',
      title: 'Example Bot — BotHot 审计',
      description: '一个用于公开配置审计的示例 Bot。',
      imageAlt: 'BotHot 审计预览',
      indexable: true,
    });

    expect(metadata).toMatchObject({
      alternates: {
        canonical: 'https://bothot.test/zh/bots/example-bot',
        languages: {
          en: 'https://bothot.test/en/bots/example-bot',
          'zh-Hans': 'https://bothot.test/zh/bots/example-bot',
          'x-default': 'https://bothot.test/en/bots/example-bot',
        },
      },
      robots: INDEXABLE_ROBOTS,
      openGraph: {
        type: 'website',
        siteName: 'BotHot',
        locale: 'zh_CN',
        alternateLocale: ['en_US'],
        images: [{
          url: 'https://bothot.test/zh/bots/example-bot/opengraph-image',
          alt: 'BotHot 审计预览',
          width: 1200,
          height: 630,
          type: 'image/png',
        }],
      },
      twitter: {
        card: 'summary_large_image',
        images: [{
          url: 'https://bothot.test/zh/bots/example-bot/opengraph-image',
          alt: 'BotHot 审计预览',
          width: 1200,
          height: 630,
          type: 'image/png',
        }],
      },
    });
  });

  it('keeps the canonical but marks a non-indexable detail noindex', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    const metadata = buildDetailMetadata({
      locale: 'en',
      pathname: '/bots/example-bot',
      title: 'Example Bot — BotHot Audit',
      description: 'An example Bot with a published public configuration audit.',
      imageAlt: 'BotHot audit preview',
      indexable: false,
    });

    expect(metadata.alternates?.canonical).toBe('https://bothot.test/en/bots/example-bot');
    expect(metadata.robots).toEqual(NO_INDEX_ROBOTS);
  });
});
