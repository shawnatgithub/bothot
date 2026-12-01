'use client';

import { useTranslations } from 'next-intl';
import { PRIMARY_NAV_ITEMS, SECONDARY_NAV_ITEMS } from './site-header';
import { SidebarNavList, SiteBar, Wordmark } from './site-nav-parts';

/** 工作台页面（排行榜 / 广场 / 控制台）使用的左侧固定导航栏。 */
export function AppSidebar() {
  const t = useTranslations('nav');

  return (
    <header className="sticky top-0 z-40">
      <div className="fixed inset-y-0 left-0 z-40 hidden w-[var(--app-sidebar-width)] flex-col border-r border-app-border bg-app-surface lg:flex">
        <div className="px-6 py-7">
          <Wordmark label={t('brand')} />
        </div>
        <nav aria-label={t('primary')} className="flex-1 px-3 py-2">
          <ul className="space-y-1">
            <SidebarNavList items={PRIMARY_NAV_ITEMS} />
          </ul>
        </nav>
        <nav aria-label={t('discover')} className="border-t border-app-border px-3 py-5">
          <p className="mb-2 px-3 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted">
            {t('discover')}
          </p>
          <ul className="space-y-1">
            <SidebarNavList items={SECONDARY_NAV_ITEMS} />
          </ul>
        </nav>
      </div>

      <SiteBar />
    </header>
  );
}
