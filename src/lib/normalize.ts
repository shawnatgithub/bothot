export interface NormalizedBotUrl {
  officialUrl: string;
  canonicalKey: string;
}

export function normalizeBotUrl(input: string): NormalizedBotUrl {
  let url: URL;

  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('Invalid bot URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only HTTP(S) bot URLs are supported');
  }

  if (!url.hostname) {
    throw new Error('Invalid bot URL');
  }

  if (url.username || url.password) {
    throw new Error('Bot URLs must not contain credentials');
  }

  url.protocol = 'https:';
  url.hostname = url.hostname.toLowerCase();
  url.search = '';
  url.hash = '';

  if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }

  const authority = `${url.hostname}${url.port ? `:${url.port}` : ''}`;

  return {
    officialUrl: url.toString(),
    canonicalKey: `${authority}${url.pathname}`,
  };
}
