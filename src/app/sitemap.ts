import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { getSiteUrl, publicLanguagePaths } from '@/components/public/seo-url';
import { getPublicSitemapSlugs } from '@/lib/public-api/sitemap';

export const revalidate = 300;

const STATIC_PATHS = [
  '/',
  '/leaderboard',
  '/new',
  '/trending',
  '/square',
  '/methodology',
  '/privacy',
  '/terms',
  '/disclaimer',
  '/contact',
] as const;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const origin = getSiteUrl().origin;
  const slugs = await getPublicSitemapSlugs();
  const paths = [
    ...STATIC_PATHS,
    ...slugs.map((slug) => `/bots/${encodeURIComponent(slug)}`),
  ];

  return paths.flatMap((path) => {
    const languages = publicLanguagePaths(path);
    const en = new URL(languages.en, `${origin}/`).toString();
    const zh = new URL(languages['zh-Hans'], `${origin}/`).toString();
    const absoluteLanguages = { en, 'zh-Hans': zh, 'x-default': en };
    const changeFrequency = path === '/' || path === '/leaderboard' || path === '/new' || path === '/trending' || path === '/square' || path.startsWith('/bots/')
      ? 'daily' as const
      : 'monthly' as const;

    return (['en', 'zh'] as const).map((locale) => ({
      url: locale === 'en' ? en : zh,
      changeFrequency,
      alternates: { languages: absoluteLanguages },
    }));
  });
}
