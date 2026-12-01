'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { AppSidebar } from './app-sidebar';
import { SiteNavbar } from './site-navbar';
import { isCanvasPath } from './nav-mode';

const CANVAS_WRAP =
  'mx-auto flex w-full max-w-[var(--app-content-width)] flex-1 flex-col px-4 sm:px-6';

/**
 * 首页走画布模式（顶栏 + 居中满宽内容），其余页面保留左侧栏；两种模式都只渲染一套导航。
 */
export function PublicAppShell({ children }: { children: ReactNode }) {
  const canvas = isCanvasPath(usePathname());

  return (
    <div className={`flex min-h-screen flex-col ${canvas ? '' : 'lg:pl-[var(--app-sidebar-width)]'}`}>
      {canvas ? <SiteNavbar /> : <AppSidebar />}
      <div className={canvas ? CANVAS_WRAP : 'flex flex-1 flex-col'}>{children}</div>
    </div>
  );
}
