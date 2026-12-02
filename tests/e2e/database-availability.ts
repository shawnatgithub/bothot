import { resolveE2EDatabaseUrl } from './database-url';

// E2E 默认在 CI 的合成不可达 DATABASE_URL 下运行，服务端渲染的数据库分面
// （分类、连接器、站点地图）此时没有真实内容，只能跳过而非降低断言。
export const hasE2EDatabase = resolveE2EDatabaseUrl(process.env.DATABASE_URL) !== null;

export const databaseSkipReason =
  'DATABASE_URL is absent; database-backed server rendering assertions were skipped.';
