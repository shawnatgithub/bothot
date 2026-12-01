export interface NavItem {
  key: string;
  href: string;
  requiresAuth?: boolean;
}

export const PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  { key: 'home', href: '/' },
  { key: 'leaderboard', href: '/leaderboard' },
  { key: 'myBots', href: '/my-bots', requiresAuth: true },
  { key: 'botSquare', href: '/square' },
  { key: 'profile', href: '/profile', requiresAuth: true },
] as const;

export const SECONDARY_NAV_ITEMS: readonly NavItem[] = [
  { key: 'new', href: '/new' },
  { key: 'trending', href: '/trending' },
  { key: 'news', href: '/news' },
  { key: 'methodology', href: '/methodology' },
] as const;

export function normalizePathname(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export function needsLoginPrompt(item: NavItem, status: string): boolean {
  return item.requiresAuth === true && status === 'unauthenticated';
}

export function loginCallbackPath(locale: string, href: string): string {
  return href === '/' ? `/${locale}` : `/${locale}${href}`;
}

export function isActivePath(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  if (href === '/profile') return pathname === '/profile' || pathname === '/me';
  return pathname === href || pathname.startsWith(`${href}/`);
}
