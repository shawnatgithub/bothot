const EMBEDDED_BROWSER_PATTERN =
  /MicroMessenger|Weibo|(?:QQ|TIM)\/[\d.]+|TwitterAndroid\/[\d.]+|Twitter for (?:iPhone|iPad)\/[\d.]+/i;

export function isInAppBrowser(userAgent: string | null): boolean {
  return userAgent !== null && EMBEDDED_BROWSER_PATTERN.test(userAgent);
}
