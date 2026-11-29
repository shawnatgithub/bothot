import {
  type PreflightInput,
  type PreflightRisk,
  type RuleHit,
  runRulePreflight,
} from './preflight';

/**
 * Maps catalog-collection candidates onto the existing Phase-1 preflight
 * rules (runRulePreflight). No new audit rules are invented here; this only
 * assembles the audit input from allowed public metadata and maps the
 * preflight risk onto safety levels per the import mandate:
 * high→red, medium→yellow, insufficient→gray, low→gray (low never means
 * green — it only means no existing rule matched).
 */

/** Only the provenance domains are trusted; any other outbound URL is R-01 evidence. */
export const PREFLIGHT_PROVENANCE_DOMAINS = ['x.ai', 'x.com', 'github.com'] as const;

export type PreflightSafetyLevel = 'red' | 'yellow' | 'gray';

export interface AuditCandidateInput {
  summaryEn: string;
  summaryZh: string | null;
  connectorKeys: readonly string[];
  outboundUrls: readonly string[];
}

export interface MappedRuleHit {
  rule_id: string;
  evidence_en: string;
  evidence_zh: string;
}

export interface CandidateAuditResult {
  risk: PreflightRisk;
  safetyLevel: PreflightSafetyLevel;
  ruleHits: MappedRuleHit[];
}

export function mapRiskToSafetyLevel(risk: PreflightRisk): PreflightSafetyLevel {
  switch (risk) {
    case 'high':
      return 'red';
    case 'medium':
      return 'yellow';
    case 'insufficient':
    case 'low':
    default:
      return 'gray';
  }
}

export function buildPreflightInput(input: {
  summaryEn: string;
  summaryZh: string | null;
  connectorKeys: readonly string[];
  outboundUrls: readonly string[];
}): PreflightInput {
  return {
    text: `${input.summaryEn}\n${input.summaryZh ?? ''}`,
    connectors: [...input.connectorKeys],
    outboundUrls: [...input.outboundUrls],
    allowedDomains: [...PREFLIGHT_PROVENANCE_DOMAINS],
  };
}

const EVIDENCE_ZH_DICTIONARY: Record<string, string> = {
  password: '密码',
  'api key': 'API 密钥',
  'api-key': 'API 密钥',
  api_key: 'API 密钥',
  apikey: 'API 密钥',
  'verification code': '验证码',
  'custom code': '自定义代码',
  'custom script': '自定义脚本',
  'custom scripts': '自定义脚本',
  scripts: '脚本',
  script: '脚本',
  'private skill': '私有技能',
  'private skills': '私有技能',
  'mcp server': 'MCP 服务器',
  'mcp servers': 'MCP 服务器',
  'custom mcp': '自定义 MCP',
};

const CJK_PATTERN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/**
 * Reliable keyword translation only. Anything untranslatable (URLs, CJK
 * evidence, unknown phrases) keeps the original text, matching the
 * "keep the original when translation is unreliable" mandate.
 */
export function translateEvidenceZh(evidence: string): string {
  const trimmed = evidence.trim();
  if (!trimmed) return evidence;
  if (CJK_PATTERN.test(trimmed)) return evidence;
  if (/^https?:\/\//i.test(trimmed)) return evidence;
  return EVIDENCE_ZH_DICTIONARY[trimmed.toLowerCase()] ?? evidence;
}

export function buildRuleHits(hits: readonly RuleHit[]): MappedRuleHit[] {
  return hits.map((hit) => ({
    rule_id: hit.ruleId,
    evidence_en: hit.evidence,
    evidence_zh: translateEvidenceZh(hit.evidence),
  }));
}

export function runCandidateAudit(candidate: AuditCandidateInput): CandidateAuditResult {
  const result = runRulePreflight(
    buildPreflightInput({
      summaryEn: candidate.summaryEn,
      summaryZh: candidate.summaryZh,
      connectorKeys: candidate.connectorKeys,
      outboundUrls: candidate.outboundUrls,
    }),
  );
  return {
    risk: result.risk,
    safetyLevel: mapRiskToSafetyLevel(result.risk),
    ruleHits: buildRuleHits(result.hits),
  };
}
