import { notFound, redirect } from 'next/navigation';
import {
  AuthenticationRequiredError,
  PermissionDeniedError,
  requirePermission,
} from '@/lib/rbac';

export const dynamic = 'force-dynamic';

/**
 * 管理后台布局守卫：所有 /admin/* 页面要求 news.manage 权限
 * （ops/reviewer/admin；admin 额外校验 GitHub 2FA 时效）。
 * proxy.ts 只挡无 Cookie 请求，真正的 RBAC 判定在这里完成。
 * /admin 不在 [locale] 段下，文案走 next-intl 请求级默认解析。
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  try {
    await requirePermission('news.manage');
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) redirect('/');
    if (error instanceof PermissionDeniedError) notFound();
    throw error;
  }

  return (
    <div className="mx-auto min-w-0 max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <p className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-brand-700">
        BotHot / OPS
      </p>
      {children}
    </div>
  );
}
