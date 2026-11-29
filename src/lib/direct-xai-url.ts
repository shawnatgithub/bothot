export function isDirectXaiBotUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const authority = /^https:\/\/([^/?#]*)/i.exec(value)?.[1].toLowerCase();
    return url.protocol === 'https:'
      && (url.hostname === 'x.ai' || url.hostname === 'www.x.ai')
      && authority === url.hostname
      && !url.username
      && !url.password
      && !url.port
      && !value.includes('?')
      && !value.includes('#')
      && /^\/bot\/[^/]+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}
