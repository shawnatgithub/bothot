'use client';

/**
 * 新闻出站点击埋点：navigator.sendBeacon 非阻塞上报，
 * 失败时静默降级（绝不阻塞跳转），与全站出站埋点约定一致。
 */
export function trackNewsClick(articleId: string): void {
  try {
    const payload = JSON.stringify({ articleId });
    const blob = new Blob([payload], { type: 'application/json' });
    if (!navigator.sendBeacon('/api/v1/news/click', blob)) {
      fetch('/api/v1/news/click', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => undefined);
    }
  } catch {
    // 埋点失败不影响用户跳转
  }
}
