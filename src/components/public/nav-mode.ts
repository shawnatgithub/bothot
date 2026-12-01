/**
 * 首页使用「画布模式」（顶部导航 + 居中满宽内容），其余工作台页面保留左侧栏。
 * 只判定语言根路径，因此 `/en`、`/zh/` 都算画布，`/en/news` 不算。
 */
export const CANVAS_PATTERN = /^\/(?:en|zh)?\/?$/;

export function isCanvasPath(pathname: string): boolean {
  return CANVAS_PATTERN.test(pathname);
}
