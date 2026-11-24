/**
 * CI compliance gate (AGENTS.md §2):
 *  - banned guarantee wording ("Verified" / "Safe" / "认证" / "安全保证")
 *    is rejected everywhere except inside approved negation statements
 *    such as "不构成任何安全保证" or "not a safety guarantee".
 *
 * Run with: pnpm check:compliance
 */
import { resolve } from 'node:path';
import { scanCompliance } from './lib/compliance';

const violations = scanCompliance(resolve(process.cwd()));

if (violations.length > 0) {
  console.error(
    `Compliance check FAILED: ${violations.length} violation(s) of banned guarantee wording.\n`,
  );

  for (const violation of violations) {
    console.error(
      `  [${violation.term}] ${violation.file}:${violation.line}\n    ${violation.content}`,
    );
  }

  console.error(
    '\nBanned terms may only appear inside negation statements (e.g. "不构成任何安全保证" / "not a safety guarantee").',
  );
  process.exit(1);
}

console.log('Compliance check passed: no banned guarantee wording found.');
