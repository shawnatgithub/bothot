import type { Metadata } from 'next';
import { getMessages, getTranslations } from 'next-intl/server';
import type { Locale } from '@/types/api-contract';
import { ContentPage, type ContentSection } from './content-page';
import { publicMetadata } from './seo-url';

export type LegalPageKey = 'privacy' | 'terms' | 'disclaimer';

export interface LegalPageCopy {
  title: string;
  description: string;
  sections: ContentSection[];
}

export async function readLegalCopy(locale: Locale, key: LegalPageKey): Promise<LegalPageCopy> {
  const messages = await getMessages({ locale });
  const legal = messages.legal as unknown as Record<LegalPageKey, LegalPageCopy>;
  return legal[key];
}

export async function generateLegalMetadata(
  locale: Locale,
  key: LegalPageKey,
): Promise<Metadata> {
  const copy = await readLegalCopy(locale, key);
  const og = await getTranslations({ locale, namespace: 'og' });
  return publicMetadata(locale, `/${key}`, `${copy.title} | BotHot`, copy.description, og('defaultAlt'));
}

export function LegalPage({ copy }: { copy: LegalPageCopy }) {
  return <ContentPage title={copy.title} description={copy.description} sections={copy.sections} />;
}
