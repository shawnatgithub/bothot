import type { Metadata } from 'next';
import type { Locale } from '@/types/api-contract';
import {
  INDEXABLE_ROBOTS,
  NO_INDEX_ROBOTS,
  publicMetadata,
} from '@/components/public/seo-url';

export function buildDetailMetadata(input: {
  locale: Locale;
  pathname: string;
  title: string;
  description: string;
  imageAlt: string;
  indexable: boolean;
}): Metadata {
  const metadata = publicMetadata(
    input.locale,
    input.pathname,
    input.title,
    input.description,
    input.imageAlt,
    `${input.pathname}/opengraph-image`,
  );

  return {
    ...metadata,
    robots: input.indexable ? INDEXABLE_ROBOTS : NO_INDEX_ROBOTS,
  };
}
