import type { Locale, SafetyLevel } from '@/types/api-contract';

export const OG_SIZE = { width: 1200, height: 630 } as const;

function ogTextUnits(value: string): number {
  return Array.from(value).reduce((total, character) => total + (/\s/.test(character) ? 0.35 : 1), 0);
}

export function wrapOgText(value: string, maxWidth: number, fontSize: number, maxLines = 1): string[] {
  if (maxWidth <= 0 || fontSize <= 0 || maxLines <= 0) return [];
  const maxUnits = Math.floor(maxWidth / fontSize);
  if (maxUnits < 1) return [];

  const characters = Array.from(value.trim());
  if (characters.length === 0) return [''];

  const lines: string[] = [];
  let line = '';
  let units = 0;
  let truncated = false;

  for (const character of characters) {
    if (lines.length >= maxLines) {
      truncated = true;
      break;
    }
    const characterUnits = /\s/.test(character) ? 0.35 : 1;
    if (line && units + characterUnits > maxUnits) {
      lines.push(line);
      line = '';
      units = 0;
      if (lines.length >= maxLines) {
        truncated = true;
        break;
      }
    }
    line += character;
    units += characterUnits;
  }

  if (line) lines.push(line);
  if (truncated && lines.length > 0) {
    const lastLine = Array.from(lines[lines.length - 1]);
    while (lastLine.length > 0 && ogTextUnits(lastLine.join('')) + 1 > maxUnits) {
      lastLine.pop();
    }
    lines[lines.length - 1] = `${lastLine.join('')}…`;
  }
  return lines;
}

export function getRiskBadge(level: SafetyLevel, locale: Locale): {
  color: string;
  label: string;
} {
  const labels: Record<SafetyLevel, { en: string; zh: string }> = {
    green: { en: 'BotHot Audit · Low Risk', zh: 'BotHot 审计 · 低风险' },
    yellow: { en: 'BotHot Audit · Medium Risk', zh: 'BotHot 审计 · 中风险' },
    gray: { en: 'BotHot Audit · Insufficient Info', zh: 'BotHot 审计 · 信息不足' },
    red: { en: 'BotHot Audit · High Risk', zh: 'BotHot 审计 · 高风险' },
  };
  const colors: Record<SafetyLevel, string> = {
    green: '#16a34a',
    yellow: '#d97706',
    gray: '#6b7280',
    red: '#dc2626',
  };
  return { color: colors[level], label: labels[level][locale] };
}
