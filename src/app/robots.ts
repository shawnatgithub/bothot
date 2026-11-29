import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/components/public/seo-url';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api/',
        '/admin/',
        '/en/me$',
        '/en/me/',
        '/zh/me$',
        '/zh/me/',
        '/en/profile$',
        '/en/profile/',
        '/zh/profile$',
        '/zh/profile/',
        '/en/my-bots$',
        '/en/my-bots/',
        '/zh/my-bots$',
        '/zh/my-bots/',
        '/en/submit',
        '/zh/submit',
        '/en/appeal/',
        '/zh/appeal/',
      ],
    },
    sitemap: `${getSiteUrl().origin}/sitemap.xml`,
  };
}
