import type { Metadata } from 'next';
import type { Locale } from '@/types/api-contract';
import { OG_SIZE } from './og';

export const INDEXABLE_ROBOTS = { index: true, follow: true } as const;
export const NO_INDEX_ROBOTS = { index: false, follow: true } as const;

export function getSiteUrl(): URL {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured && process.env.NODE_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_SITE_URL is required in production');
  }

  const url = new URL(configured || 'http://127.0.0.1:3000');
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:')
    || url.username
    || url.password
  ) {
    throw new Error('NEXT_PUBLIC_SITE_URL must be an HTTP(S) URL without credentials');
  }

  const loopback = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname.toLowerCase());
  if (process.env.NODE_ENV === 'production' && url.protocol === 'http:' && !loopback) {
    throw new Error('NEXT_PUBLIC_SITE_URL must use HTTPS in production except for explicit loopback HTTP');
  }
  return url;
}

function normalizePublicPath(pathname: string): string {
  if (
    !pathname.startsWith('/')
    || pathname.startsWith('//')
    || pathname.includes('?')
    || pathname.includes('#')
    || pathname.includes('\\')
  ) {
    throw new Error('Public metadata paths must be local absolute paths without query or fragment');
  }
  return pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
}

export function publicLanguagePaths(pathname: string): {
  en: string;
  'zh-Hans': string;
  'x-default': string;
} {
  const path = normalizePublicPath(pathname);
  const en = path === '/' ? '/en/' : `/en${path}`;
  const zh = path === '/' ? '/zh/' : `/zh${path}`;
  return { en, 'zh-Hans': zh, 'x-default': en };
}

function absolutePublicUrl(path: string): string {
  return new URL(path, getSiteUrl()).toString();
}

export function publicMetadata(
  locale: Locale,
  pathname: string,
  title: string,
  description: string,
  imageAlt: string,
  imagePath = '/opengraph-image',
): Metadata {
  const languages = publicLanguagePaths(pathname);
  const canonical = absolutePublicUrl(locale === 'zh' ? languages['zh-Hans'] : languages.en);
  const absoluteLanguages = {
    en: absolutePublicUrl(languages.en),
    'zh-Hans': absolutePublicUrl(languages['zh-Hans']),
    'x-default': absolutePublicUrl(languages['x-default']),
  };
  const image = {
    url: absolutePublicUrl(`/${locale}${imagePath}`),
    alt: imageAlt,
    width: OG_SIZE.width,
    height: OG_SIZE.height,
    type: 'image/png',
  };
  return {
    title,
    description,
    alternates: { canonical, languages: absoluteLanguages },
    robots: INDEXABLE_ROBOTS,
    openGraph: {
      type: 'website',
      siteName: 'BotHot',
      url: canonical,
      title,
      description,
      locale: locale === 'zh' ? 'zh_CN' : 'en_US',
      alternateLocale: [locale === 'zh' ? 'en_US' : 'zh_CN'],
      images: [image],
    },
    twitter: { card: 'summary_large_image', images: [image] },
  };
}
