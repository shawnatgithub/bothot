/**
 * CI compliance gate (AGENTS.md §2):
 *  - banned guarantee wording ("Verified" / "Safe" / "认证" / "安全保证")
 *    is rejected everywhere except inside approved negation statements
 *    such as "不构成任何安全保证" or "not a safety guarantee".
 *
 * Run with: pnpm check:compliance
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SCAN_DIRS = ['src', 'messages', 'prisma'];
const SCAN_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.css', '.prisma']);
const IGNORED_PATHS = new Set([
  'src/generated',
  'scripts/check-compliance.ts', // this file defines the banned patterns
]);

const BANNED_PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: 'Verified', pattern: /Verified/ },
  { name: 'Safe', pattern: /\bSafe\b/ },
  { name: '认证', pattern: /认证/ },
  { name: '安全保证', pattern: /安全保证/ },
];

// Negation statements allowed by AGENTS.md §2 ("仅允许出现在独立免责声明的否定句中").
const NEGATION_PATTERNS: RegExp[] = [
  /不构成任何安全保证/,
  /不构成.*安全保证/,
  /不提供.*安全保证/,
  /not a safety guarantee/i,
  /not a security guarantee/i,
  /no safety guarantee/i,
  /does not (constitute|provide|offer) (a )?safety guarantee/i,
];

interface Violation {
  file: string;
  line: number;
  term: string;
  content: string;
}

function collectFiles(dir: string, base: string, files: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    const relPath = join(base, entry.name);
    if (IGNORED_PATHS.has(relPath.replaceAll('\\', '/'))) continue;
    if (entry.isDirectory()) {
      collectFiles(fullPath, relPath, files);
    } else if (SCAN_EXTENSIONS.has(entry.name.slice(entry.name.lastIndexOf('.')))) {
      files.push(fullPath);
    }
  }
}

function scan(): Violation[] {
  const files: string[] = [];
  for (const dir of SCAN_DIRS) {
    collectFiles(dir, dir, files);
  }

  const violations: Violation[] = [];
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (NEGATION_PATTERNS.some((p) => p.test(line))) continue;
      for (const { name, pattern } of BANNED_PATTERNS) {
        if (pattern.test(line)) {
          violations.push({ file, line: i + 1, term: name, content: line.trim().slice(0, 120) });
        }
      }
    }
  }
  return violations;
}

const violations = scan();
if (violations.length > 0) {
  console.error(`Compliance check FAILED: ${violations.length} violation(s) of banned guarantee wording.\n`);
  for (const v of violations) {
    console.error(`  [${v.term}] ${v.file}:${v.line}\n    ${v.content}`);
  }
  console.error('\nBanned terms may only appear inside negation statements (e.g. "不构成任何安全保证" / "not a safety guarantee").');
  process.exit(1);
}
console.log('Compliance check passed: no banned guarantee wording found.');
