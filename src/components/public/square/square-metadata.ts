import type { Metadata } from 'next';
import type { Locale } from '@/types/api-contract';
import {
  INDEXABLE_ROBOTS,
  NO_INDEX_ROBOTS,
  publicMetadata,
} from '@/components/public/seo-url';
import { shouldNoindexSquare, type SquareSearchParams } from './square-query';

export interface SquareMetadataInput {
  locale: Locale;
  searchParams: SquareSearchParams;
  title: string;
  description: string;
  imageAlt: string;
}

export function buildSquareMetadata({
  locale,
  searchParams,
  title,
  description,
  imageAlt,
}: SquareMetadataInput): Metadata {
  return {
    ...publicMetadata(locale, '/square', title, description, imageAlt),
    robots: shouldNoindexSquare(searchParams) ? NO_INDEX_ROBOTS : INDEXABLE_ROBOTS,
  };
}
