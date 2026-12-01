export const PRIMARY_NAV_ITEMS = [
  { key: 'home', href: '/' },
  { key: 'leaderboard', href: '/leaderboard' },
  { key: 'myBots', href: '/my-bots' },
  { key: 'botSquare', href: '/square' },
  { key: 'profile', href: '/profile' },
] as const;

export const SECONDARY_NAV_ITEMS = [
  { key: 'new', href: '/new' },
  { key: 'trending', href: '/trending' },
  { key: 'news', href: '/news' },
  { key: 'methodology', href: '/methodology' },
] as const;

export type NavItem = (typeof PRIMARY_NAV_ITEMS)[number] | (typeof SECONDARY_NAV_ITEMS)[number];

export function normalizePathname(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export function isActivePath(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  if (href === '/profile') return pathname === '/profile' || pathname === '/me';
  return pathname === href || pathname.startsWith(`${href}/`);
}
