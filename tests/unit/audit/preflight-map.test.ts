import { describe, expect, it } from 'vitest';

import {
  buildPreflightInput,
  buildRuleHits,
  mapRiskToSafetyLevel,
  PREFLIGHT_PROVENANCE_DOMAINS,
  runCandidateAudit,
  translateEvidenceZh,
} from '../../../src/lib/audit/preflight-map';
import { buildCandidate, type RawCatalogEntry } from '../../../src/lib/adapters/catalog';

const CTX = {
  sourceRepository: 'https://github.com/example/awesome-bots',
  sourceFile: 'catalog.json',
  sourceFileSha256: 'abc123',
  catalogGeneratedAt: '2026-11-27',
  retrievedAt: '2026-11-28T00:00:00.000Z',
};

function entry(overrides: Partial<RawCatalogEntry> = {}): RawCatalogEntry {
  return {
    slug: 'sample-bot',
    name: 'Sample Bot',
    author: { name: 'Jane', url: 'https://x.com/janedoe' },
    summary: 'A well-documented assistant that drafts weekly reports for your team.',
    summary_zh: '为团队撰写每周报告的助手',
    import: 'https://x.ai/bot/AbcDef123456',
    category: 'coding-shipping',
    license: 'CC0-1.0',
    updated: '2026-10-01',
    shelf: 'raw',
    ...overrides,
  };
}

function auditEntry(overrides: Partial<RawCatalogEntry> = {}): RawCatalogEntry {
  return entry(overrides);
}

function audit(overrides: Partial<RawCatalogEntry> = {}) {
  const built = buildCandidate(auditEntry(overrides), CTX);
  if (!built.ok) throw new Error('expected valid candidate');
  return runCandidateAudit(built.candidate);
}

describe('mapRiskToSafetyLevel', () => {
  it('maps high→red and medium→yellow', () => {
    expect(mapRiskToSafetyLevel('high')).toBe('red');
    expect(mapRiskToSafetyLevel('medium')).toBe('yellow');
  });

  it('maps insufficient→gray and never maps low→green', () => {
    expect(mapRiskToSafetyLevel('insufficient')).toBe('gray');
    expect(mapRiskToSafetyLevel('low')).toBe('gray');
  });
});

describe('PREFLIGHT_PROVENANCE_DOMAINS', () => {
  it('allowlists only the provenance domains used for collection', () => {
    expect(PREFLIGHT_PROVENANCE_DOMAINS).toEqual(['x.ai', 'x.com', 'github.com']);
  });
});

describe('buildPreflightInput', () => {
  it('scans both public summaries and keeps provenance-only allowlist', () => {
    const input = buildPreflightInput({
      summaryEn: 'English summary.',
      summaryZh: '中文摘要',
      connectorKeys: ['gmail'],
      outboundUrls: ['https://app.example.com/api'],
    });
    expect(input.text).toBe('English summary.\n中文摘要');
    expect(input.connectors).toEqual(['gmail']);
    expect(input.outboundUrls).toEqual(['https://app.example.com/api']);
    expect(input.allowedDomains).toEqual(['x.ai', 'x.com', 'github.com']);
  });
});

describe('runCandidateAudit', () => {
  it('returns gray with no rule hits for a clean public summary', () => {
    const result = audit();
    expect(result.risk).toBe('low');
    expect(result.safetyLevel).toBe('gray');
    expect(result.ruleHits).toEqual([]);
  });

  it('maps an unlisted outbound URL (R-01) to red', () => {
    const result = audit({
      summary: 'Works with the panel hosted at https://panel.example.net/control for controls.',
    });
    expect(result.risk).toBe('high');
    expect(result.safetyLevel).toBe('red');
    expect(result.ruleHits[0].rule_id).toBe('R-01');
    expect(result.ruleHits[0].evidence_en).toContain('panel.example.net');
  });

  it('maps credential collection wording (R-03) to red with a translated evidence', () => {
    const result = audit({ summary: 'It will ask you for your password before running reports.' });
    expect(result.safetyLevel).toBe('red');
    const hit = result.ruleHits.find((hit) => hit.rule_id === 'R-03');
    expect(hit?.evidence_en).toBe('password');
    expect(hit?.evidence_zh).toBe('密码');
  });

  it('maps custom-script wording (G-01) to gray', () => {
    const result = audit({ summary: 'Uses custom scripts to organize your files neatly.' });
    expect(result.risk).toBe('insufficient');
    expect(result.safetyLevel).toBe('gray');
    expect(result.ruleHits[0].rule_id).toBe('G-01');
  });

  it('maps a risky public connector (Y-01) to yellow', () => {
    const result = audit({ connectors: ['Post results through the gmail connector'] });
    expect(result.risk).toBe('medium');
    expect(result.safetyLevel).toBe('yellow');
    expect(result.ruleHits[0].rule_id).toBe('Y-01');
    expect(result.ruleHits[0].evidence_en).toBe('gmail');
  });

  it('detects keywords that only appear in the public Chinese summary', () => {
    const result = audit({ summary_zh: '会向用户索要验证码后继续操作' });
    expect(result.safetyLevel).toBe('red');
    const hit = result.ruleHits.find((hit) => hit.rule_id === 'R-03');
    expect(hit?.evidence_en).toBe('验证码');
    expect(hit?.evidence_zh).toBe('验证码');
  });
});

describe('buildRuleHits', () => {
  it('preflights the shared evidence with rule_id/evidence_en/evidence_zh keys', () => {
    const hits = buildRuleHits([
      { ruleId: 'R-03', risk: 'high', evidence: 'api key' },
      { ruleId: 'R-01', risk: 'high', evidence: 'https://webhook.example.org/hook' },
    ]);
    expect(hits).toEqual([
      {
        rule_id: 'R-03',
        evidence_en: 'api key',
        evidence_zh: 'API 密钥',
      },
      {
        rule_id: 'R-01',
        evidence_en: 'https://webhook.example.org/hook',
        evidence_zh: 'https://webhook.example.org/hook',
      },
    ]);
  });
});

describe('translateEvidenceZh', () => {
  it('translates known rule keywords and keeps URLs and CJK evidence as-is', () => {
    expect(translateEvidenceZh('password')).toBe('密码');
    expect(translateEvidenceZh('custom scripts')).toBe('自定义脚本');
    expect(translateEvidenceZh('https://example.com/hook')).toBe('https://example.com/hook');
    expect(translateEvidenceZh('验证码')).toBe('验证码');
    expect(translateEvidenceZh('an unusual phrase')).toBe('an unusual phrase');
  });
});
