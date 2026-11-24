import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const SCAN_DIRS = ['src', 'messages', 'prisma'];
const SCAN_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.css', '.prisma']);
const IGNORED_PATHS = new Set(['src/generated', 'scripts/check-compliance.ts']);

const BANNED_PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: 'Verified', pattern: /Verified/ },
  { name: 'Safe', pattern: /\bSafe\b/ },
  { name: '认证', pattern: /认证/ },
  { name: '安全保证', pattern: /安全保证/ },
];

const NEGATION_PATTERNS: RegExp[] = [
  /(?<!(?:并非|不是|绝非)\s*)不构成(?:任何)?安全保证/,
  /(?<!(?:并非|不是|绝非)\s*)不提供(?:任何)?安全保证/,
  /not a safety guarantee/i,
  /not a security guarantee/i,
  /no safety guarantee/i,
  /does not (constitute|provide|offer) (a )?safety guarantee/i,
];

export interface ComplianceViolation {
  file: string;
  line: number;
  term: string;
  content: string;
}

export function scanComplianceText(file: string, content: string): ComplianceViolation[] {
  const violations: ComplianceViolation[] = [];
  const lines = content.split('\n');

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const scanLine = NEGATION_PATTERNS.reduce(
      (current, pattern) => current.replace(pattern, ''),
      line,
    );

    for (const { name, pattern } of BANNED_PATTERNS) {
      if (pattern.test(scanLine)) {
        violations.push({
          file,
          line: index + 1,
          term: name,
          content: line.trim().slice(0, 120),
        });
      }
    }
  }

  return violations;
}

function collectFiles(dir: string, relativeDir: string, files: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    const entryRelativePath = join(relativeDir, entry.name).replaceAll('\\', '/');

    if (IGNORED_PATHS.has(entryRelativePath)) continue;

    if (entry.isDirectory()) {
      collectFiles(fullPath, entryRelativePath, files);
    } else if (SCAN_EXTENSIONS.has(entry.name.slice(entry.name.lastIndexOf('.')))) {
      files.push(fullPath);
    }
  }
}

export function scanCompliance(rootDir: string): ComplianceViolation[] {
  const files: string[] = [];

  for (const dir of SCAN_DIRS) {
    const fullDir = join(rootDir, dir);
    if (!existsSync(fullDir)) {
      throw new Error(`Missing compliance scan directory: ${dir}`);
    }
    collectFiles(fullDir, dir, files);
  }

  const violations: ComplianceViolation[] = [];
  for (const file of files) {
    const repositoryPath = relative(rootDir, file).replaceAll('\\', '/');
    violations.push(...scanComplianceText(repositoryPath, readFileSync(file, 'utf8')));
  }

  return violations;
}
