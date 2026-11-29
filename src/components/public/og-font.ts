import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const OG_FONT_NAME = 'BotHot CJK';

let fontPromise: Promise<{
  name: string;
  data: ArrayBuffer;
  weight: 400;
  style: 'normal';
}> | undefined;

export function loadOgFont() {
  fontPromise ??= readFile(join(process.cwd(), 'src/components/public/og-font.otf'))
    .then((buffer) => ({
      name: OG_FONT_NAME,
      data: Uint8Array.from(buffer).buffer,
      weight: 400 as const,
      style: 'normal' as const,
    }));
  return fontPromise;
}
