import { use, type ReactNode } from 'react';
import { notFound } from 'next/navigation';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export default function BotDetailLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  // Reject malformed slugs outside the page's loading boundary so the HTTP status can be 404.
  const { slug } = use(params);
  if (!slugPattern.test(slug)) notFound();

  return children;
}
