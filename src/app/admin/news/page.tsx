import { getTranslations } from 'next-intl/server';
import {
  listAdminFetchLogs,
  listAdminNewsArticles,
  listAdminNewsSources,
} from '@/lib/news/admin';
import { AdminNewsWorkbench } from '@/components/admin/news/admin-news-workbench';

export const dynamic = 'force-dynamic';

/** T-14 新闻聚合后台：订阅源管理 + 文章审核 + 抓取日志（服务端取数，客户端变更后 router.refresh）。 */
export default async function AdminNewsPage() {
  const t = await getTranslations('adminNews');
  const [sources, articles, logs] = await Promise.all([
    listAdminNewsSources(),
    listAdminNewsArticles({ limit: 50 }),
    listAdminFetchLogs(20),
  ]);

  return (
    <div className="min-w-0">
      <h1 className="mt-2 break-words text-2xl font-bold tracking-[-0.02em] text-app-ink">
        {t('title')}
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-app-muted">{t('subtitle')}</p>
      <AdminNewsWorkbench initialSources={sources} initialArticles={articles} initialLogs={logs} />
    </div>
  );
}
