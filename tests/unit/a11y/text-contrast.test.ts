import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SCANNED_DIRS = ['src/components/public', 'src/app/[locale]'];

/** Tailwind 的 neutral-* 与项目 token 都是固定值，写死在这里才能同时守住 token 漂移。 */
const HEX: Record<string, string> = {
  'neutral-400': '#a3a3a3',
  'neutral-500': '#737373',
  'neutral-600': '#525252',
  'app-ink': '#181817',
  'app-muted': '#6d6962',
  'app-surface': '#ffffff',
  'app-bg': '#f6f5f1',
};

const MIN_BODY_RATIO = 4.5;
const HERO_BG = '#0b1220';

function channels(hex: string): number[] {
  return [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function ratio(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** alpha 合成到最暗的可能底色，得到该配色对的最坏对比度。 */
function composite(foreground: string, alpha: number, background: string): string {
  const mix = (a: number, b: number) => Math.round(a * alpha + b * (1 - alpha));
  const f = channels(foreground).map((v) => Math.round(v * 255));
  const b = channels(background).map((v) => Math.round(v * 255));
  return `#${f.map((v, i) => mix(v, b[i]!).toString(16).padStart(2, '0')).join('')}`;
}

function tsxFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  return entries.flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return entry.endsWith('.tsx') || entry.endsWith('.ts') ? [path] : [];
  });
}

const sources = SCANNED_DIRS
  .filter((dir) => {
    try {
      return statSync(join(ROOT, dir)).isDirectory();
    } catch {
      return false;
    }
  })
  .flatMap((dir) => tsxFiles(join(ROOT, dir)));

function offendingLines(pattern: RegExp): string[] {
  return sources.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .map((line, index) => ({ line, where: `${file}:${index + 1}` }))
      .filter(({ line }) => pattern.test(line))
      // 深色代码块上的浅色文字是合法用法，按同一行的背景判断。
      .filter(({ line }) => !/bg-neutral-9\d\d/.test(line))
      .map(({ where, line }) => `${where} ${line.trim()}`),
  );
}

describe('public text contrast tokens', () => {
  it('scans the public frontend sources', () => {
    expect(sources.length).toBeGreaterThan(20);
  });

  it('keeps the muted palette readable on every light surface', () => {
    expect(ratio(HEX['app-muted']!, HEX['app-surface']!)).toBeGreaterThanOrEqual(MIN_BODY_RATIO);
    expect(ratio(HEX['app-muted']!, HEX['app-bg']!)).toBeGreaterThanOrEqual(MIN_BODY_RATIO);
    expect(ratio(HEX['neutral-600']!, HEX['app-bg']!)).toBeGreaterThanOrEqual(MIN_BODY_RATIO);
    expect(ratio(HEX['neutral-500']!, HEX['app-bg']!)).toBeLessThan(MIN_BODY_RATIO);
  });

  it('avoids grey body text that fails on the light app surfaces', () => {
    expect(offendingLines(/text-neutral-(?:[1-4]00|500)(?!-)/)).toEqual([]);
  });

  it('only fades light text over the declared dark surfaces', () => {
    expect(offendingLines(/text-app-muted\/\d+|text-neutral-(?:[1-3]00)(?!-)/)).toEqual([]);
  });

  it('keeps alpha-faded text on the dark news band above 4.5:1', () => {
    const fadedSurface = sources.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/text-app-surface\/(\d+)/g)].map(
        ([, alpha]) => Number(alpha),
      ),
    );
    expect(fadedSurface.length).toBeGreaterThan(0);
    for (const alpha of fadedSurface) {
      expect(
        ratio(composite(HEX['app-surface']!, alpha / 100, HEX['app-ink']!), HEX['app-ink']!),
        `app-surface at ${alpha}% on ink`,
      ).toBeGreaterThanOrEqual(MIN_BODY_RATIO);
      expect(
        ratio(composite(HEX['app-surface']!, alpha / 100, HERO_BG), HERO_BG),
        `app-surface at ${alpha}% on the audit hero`,
      ).toBeGreaterThanOrEqual(MIN_BODY_RATIO);
    }
  });
});
