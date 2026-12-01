'use client';

import { InlinePrimaryNav, SiteBar } from './site-nav-parts';

/** 首页画布模式：单行顶栏 + DISCOVER 下拉，不再有左侧固定栏。 */
export function SiteNavbar() {
  return (
    <header className="sticky top-0 z-40">
      <SiteBar canvas nav={<InlinePrimaryNav />} />
    </header>
  );
}
