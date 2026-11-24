import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runRulePreflight, type PreflightInput } from '../src/lib/audit/preflight';

function parseStringArray(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`${field} must be an array of strings`);
  }
  return value;
}

function parseInput(value: unknown): PreflightInput {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Input must be a JSON object');
  }

  const record = value as Record<string, unknown>;
  if (typeof record.text !== 'string') {
    throw new Error('text must be a string');
  }

  return {
    text: record.text,
    connectors: parseStringArray(record.connectors, 'connectors'),
    outboundUrls: parseStringArray(record.outboundUrls, 'outboundUrls'),
    allowedDomains: parseStringArray(record.allowedDomains, 'allowedDomains'),
  };
}

function main(): void {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: pnpm exec tsx scripts/preflight.ts <input.json>');
    process.exit(1);
  }

  try {
    const input = parseInput(JSON.parse(readFileSync(resolve(inputPath), 'utf8')));
    console.log(JSON.stringify(runRulePreflight(input), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

main();
