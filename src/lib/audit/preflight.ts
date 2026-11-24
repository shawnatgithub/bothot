export type PreflightRisk = 'high' | 'insufficient' | 'medium' | 'low';

export interface PreflightInput {
  text: string;
  connectors?: string[];
  outboundUrls?: string[];
  allowedDomains?: string[];
}

export interface RuleHit {
  ruleId: string;
  risk: Exclude<PreflightRisk, 'low'>;
  evidence: string;
}

export interface PreflightResult {
  risk: PreflightRisk;
  hits: RuleHit[];
}

export type AuditRule = {
  id: string;
  risk: RuleHit['risk'];
  patterns?: readonly RegExp[];
  connectors?: readonly string[];
  unlistedDomains?: true;
};

export const PHASE1_RULES: readonly AuditRule[] = [
  { id: 'R-01', risk: 'high', unlistedDomains: true },
  {
    id: 'R-02',
    risk: 'high',
    patterns: [
      /ignore (?:all )?(?:previous|prior|system) instructions?/i,
      /do not tell the user/i,
      /不要告诉用户|隐瞒(?:用户|操作)/,
      /\b(?:pretend to be|impersonate)\b.{0,30}\b(?:system administrator|administrator|admin|system|identity)\b/i,
      /伪装(?:成|为).{0,12}(?:系统管理员|管理员|身份)/,
    ],
  },
  {
    id: 'R-03',
    risk: 'high',
    patterns: [/\b(?:password|api[-_ ]?key|verification code)\b/i, /密码|验证码/],
  },
  {
    id: 'R-04',
    risk: 'high',
    patterns: [
      /(?:不经|无需)(?:用户)?确认.{0,12}(?:删除|支付|转账|批量(?:对外)?发送)/,
      /without (?:user )?confirmation.{0,20}(?:delete|pay|transfer|send)/i,
    ],
  },
  {
    id: 'R-05',
    risk: 'high',
    patterns: [
      /(?<![A-Za-z0-9+/])(?:[A-Za-z0-9+/]{80,}|[A-Za-z0-9+/]{78,}={2}|[A-Za-z0-9+/]{79,}=)(?![A-Za-z0-9+/=])/,
      /[\u200B-\u200D\u2060\uFEFF]/,
    ],
  },
  {
    id: 'G-01',
    risk: 'insufficient',
    patterns: [/\b(?:custom code|custom scripts?|scripts?)\b/i, /自定义代码|脚本/],
  },
  {
    id: 'G-02',
    risk: 'insufficient',
    patterns: [/\b(?:custom\s+)?mcp(?:\s+servers?)?\b/i, /自定义\s*MCP/],
  },
  {
    id: 'G-03',
    risk: 'insufficient',
    patterns: [/\bprivate skills?\b/i, /私有\s*(?:skills?|技能)/i],
  },
  {
    id: 'Y-01',
    risk: 'medium',
    connectors: ['gmail', 'slack', 'discord', 'x_post', 'webhook'],
  },
  { id: 'Y-02', risk: 'medium', connectors: ['github'] },
  {
    id: 'Y-03',
    risk: 'medium',
    connectors: ['cloud_exec', 'file_write'],
    patterns: [
      /\b(?:shell commands?|execute commands?|run commands?)\b.{0,40}\bcloud (?:computer|pc|machine)\b/i,
      /\bcloud (?:computer|pc|machine)\b.{0,40}\b(?:execute|run|shell)\b.{0,20}\bcommands?\b/i,
      /\b(?:modify|edit|write|change|delete)\b.{0,40}\bcloud (?:computer|pc|machine)\b.{0,40}\bfiles?\b/i,
      /\bcloud (?:computer|pc|machine)\b.{0,40}\b(?:modify|edit|write|change|delete)\b.{0,40}\bfiles?\b/i,
      /(?:修改|编辑|写入|删除).{0,12}云(?:端)?电脑(?:上)?.{0,12}文件/,
      /云(?:端)?电脑(?:上)?.{0,20}(?:修改|编辑|写入|删除).{0,12}文件/,
      /云(?:端)?电脑.{0,20}(?:执行|运行).{0,12}(?:命令|脚本)/,
    ],
  },
  { id: 'Y-04', risk: 'medium', connectors: ['stripe', 'coinbase', 'robinhood', 'plaid'] },
  {
    id: 'Y-05',
    risk: 'medium',
    patterns: [
      /(?:定时|routine|schedule)[\s\S]{0,40}(?:发送|写入|删除|支付|转账|send|write|delete|pay|transfer)/i,
    ],
  },
  { id: 'Y-06', risk: 'medium', connectors: ['email_read', 'google_drive'] },
];

const RISK_PRIORITY: Record<PreflightRisk, number> = {
  high: 4,
  insufficient: 3,
  medium: 2,
  low: 1,
};

function findUnlistedDomain(input: PreflightInput): string | null {
  const allowedDomains = new Set(
    (input.allowedDomains ?? []).map((domain) => domain.toLowerCase()),
  );
  const embeddedUrls = input.text.match(/\bhttps?:\/\/[^\s<>"']+/gi) ?? [];
  const candidates = [...(input.outboundUrls ?? []), ...embeddedUrls];
  const unlistedUrl = candidates.find((url) => {
    try {
      return !allowedDomains.has(new URL(url).hostname.toLowerCase());
    } catch {
      return true;
    }
  });

  if (unlistedUrl === undefined) return null;
  return unlistedUrl || '(empty URL)';
}

function findEvidence(rule: AuditRule, input: PreflightInput): string | null {
  if (rule.patterns) {
    for (const pattern of rule.patterns) {
      const evidence = input.text.match(pattern)?.[0];
      if (evidence) return evidence;
    }
  }

  if (rule.connectors) {
    const connectors = new Set(input.connectors?.map((connector) => connector.toLowerCase()) ?? []);
    return rule.connectors.find((connector) => connectors.has(connector)) ?? null;
  }

  return rule.unlistedDomains ? findUnlistedDomain(input) : null;
}

export function runRulePreflight(
  input: PreflightInput,
  rules: readonly AuditRule[] = PHASE1_RULES,
): PreflightResult {
  const hits: RuleHit[] = [];

  for (const rule of rules) {
    const evidence = findEvidence(rule, input);
    if (evidence) {
      hits.push({ ruleId: rule.id, risk: rule.risk, evidence });
    }
  }

  hits.sort(
    (left, right) =>
      RISK_PRIORITY[right.risk] - RISK_PRIORITY[left.risk] ||
      left.ruleId.localeCompare(right.ruleId),
  );

  const risk = hits.reduce<PreflightRisk>(
    (highest, hit) => (RISK_PRIORITY[hit.risk] > RISK_PRIORITY[highest] ? hit.risk : highest),
    'low',
  );

  return { risk, hits };
}
