/** 新闻时间格式化：站点约定 UTC 展示，服务端与客户端共用。 */
export function formatNewsDate(locale: string, iso: string): string {
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    hour12: false,
  }).format(new Date(iso));
}
