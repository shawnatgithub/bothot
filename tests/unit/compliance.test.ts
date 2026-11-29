import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import zh from '../../messages/zh.json';
import { scanCompliance, scanComplianceText } from '../../scripts/lib/compliance';

const temporaryRoots: string[] = [];

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('localized submission wording', () => {
  it('describes possible non-listing without promising an outcome', () => {
    expect(en.t11.submission.description).toBe('Suggest a public x.ai Bot for review. Submission may not be listed.');
    expect(zh.t11.submission.description).toBe('推荐一个公开的 x.ai Bot 供审核。投稿可能不会被收录。');
    expect(en.t11.submission.description).not.toMatch(/guarantee/i);
    expect(zh.t11.submission.description).not.toContain('保证');
  });
});

describe('scanComplianceText', () => {
  it('reports a banned term with its file, line, and source content', () => {
    expect(scanComplianceText('src/page.tsx', 'export const label = "Safe";')).toEqual([
      {
        file: 'src/page.tsx',
        line: 1,
        term: 'Safe',
        content: 'export const label = "Safe";',
      },
    ]);
  });

  it('allows approved negation statements', () => {
    expect(
      scanComplianceText('messages/zh.json', '"disclaimer":"不构成任何安全保证"'),
    ).toEqual([]);
  });

  it('does not match a banned word inside a larger word', () => {
    expect(scanComplianceText('src/page.tsx', 'export const label = "Unsafe";')).toEqual([]);
  });

  it('does not exempt banned wording elsewhere on a disclaimer line', () => {
    const content = '{"badge":"Verified","disclaimer":"not a safety guarantee"}';

    expect(scanComplianceText('messages/en.json', content)).toEqual([
      {
        file: 'messages/en.json',
        line: 1,
        term: 'Verified',
        content,
      },
    ]);
  });

  it('does not let a Chinese disclaimer hide separate banned fields', () => {
    const content = '{"disclaimer":"不构成安全保证","badge":"Verified","footer":"安全保证"}';

    expect(scanComplianceText('messages/zh.json', content)).toEqual([
      {
        file: 'messages/zh.json',
        line: 1,
        term: 'Verified',
        content,
      },
      {
        file: 'messages/zh.json',
        line: 1,
        term: '安全保证',
        content,
      },
    ]);
  });

  it.each([
    '并非不构成安全保证',
    '不是不提供任何安全保证',
    '绝非不构成任何安全保证',
    '并非 不构成安全保证',
    '不是\t不提供任何安全保证',
    '绝非　不构成任何安全保证',
  ])(
    'does not treat the double negation %j as a disclaimer',
    (disclaimer) => {
      const content = `{"disclaimer":"${disclaimer}"}`;

      expect(scanComplianceText('messages/zh.json', content)).toEqual([
        {
          file: 'messages/zh.json',
          line: 1,
          term: '安全保证',
          content,
        },
      ]);
    },
  );
});

describe('scanCompliance', () => {
  it('scans configured directories and ignores generated or unsupported files', () => {
    const root = mkdtempSync(join(tmpdir(), 'bothot-compliance-'));
    temporaryRoots.push(root);

    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    mkdirSync(join(root, 'messages'), { recursive: true });
    mkdirSync(join(root, 'prisma'), { recursive: true });

    writeFileSync(join(root, 'messages', 'en.json'), '{"label":"Verified"}');
    writeFileSync(join(root, 'prisma', 'schema.prisma'), '// 认证');
    writeFileSync(join(root, 'src', 'generated', 'client.ts'), 'export const label = "Safe";');
    writeFileSync(join(root, 'messages', 'ignored.txt'), 'Verified');

    expect(scanCompliance(root)).toEqual(
      expect.arrayContaining([
        {
          file: 'messages/en.json',
          line: 1,
          term: 'Verified',
          content: '{"label":"Verified"}',
        },
        {
          file: 'prisma/schema.prisma',
          line: 1,
          term: '认证',
          content: '// 认证',
        },
      ]),
    );
    expect(scanCompliance(root)).toHaveLength(2);
  });

  it('fails when a configured scan directory is missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'bothot-compliance-'));
    temporaryRoots.push(root);
    mkdirSync(join(root, 'src'), { recursive: true });

    expect(() => scanCompliance(root)).toThrow('Missing compliance scan directory: messages');
  });
});
