import { Prisma } from '@/generated/prisma/client';
import {
  AppealStatus,
  AuthProvider,
  BotSource,
  BotStatus,
  NewsArticleStatus,
  NewsTopic,
  ReportStatus,
  SafetyLevel,
  SubmissionStatus,
  UserRole,
} from '@/generated/prisma/enums';
import { auth } from './auth';
import { prisma } from './db';

const USER_PERMISSIONS = [
  'vote',
  'bookmark',
  'submission.create',
  'appeal.create',
  'account.delete',
  'my-bots.read',
  'bot.install',
  'developer.follow',
] as const;

const OPS_PERMISSIONS = [
  'import.batch',
  'submission.review',
  'citation.create',
  'bot.archive',
  'report.export',
  'badge.generate',
  'news.manage',
] as const;

const REVIEWER_PERMISSIONS = [
  'review.workspace',
  'rule.maintain',
  'raw.view',
  'appeal.review',
] as const;

const ADMIN_PERMISSIONS = ['bot.takedown', 'bot.restore', 'config.update'] as const;

export const ADMIN_2FA_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type Permission =
  | (typeof USER_PERMISSIONS)[number]
  | (typeof OPS_PERMISSIONS)[number]
  | (typeof REVIEWER_PERMISSIONS)[number]
  | (typeof ADMIN_PERMISSIONS)[number];

export const ROLE_PERMISSIONS = {
  user: USER_PERMISSIONS,
  ops: [...USER_PERMISSIONS, ...OPS_PERMISSIONS],
  reviewer: [...USER_PERMISSIONS, ...REVIEWER_PERMISSIONS],
  admin: [
    ...new Set<Permission>([
      ...USER_PERMISSIONS,
      ...OPS_PERMISSIONS,
      ...REVIEWER_PERMISSIONS,
      ...ADMIN_PERMISSIONS,
    ]),
  ],
} satisfies Record<UserRole, readonly Permission[]>;

export class AuthenticationRequiredError extends Error {
  constructor() {
    super('Authentication required');
    this.name = 'AuthenticationRequiredError';
  }
}

export class PermissionDeniedError extends Error {
  constructor() {
    super('Permission denied');
    this.name = 'PermissionDeniedError';
  }
}

export function hasPermission(role: string, permission: Permission): boolean {
  const permissions = ROLE_PERMISSIONS[role as UserRole] as readonly Permission[] | undefined;
  return permissions?.includes(permission) ?? false;
}

export async function requirePermission(
  permission: Permission,
): Promise<{ userId: string; role: UserRole }> {
  const session = await auth();
  if (!session?.user.id) throw new AuthenticationRequiredError();

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true, deletedAt: true },
  });
  if (!user || user.deletedAt || !hasPermission(user.role, permission)) {
    throw new PermissionDeniedError();
  }

  const isUserPermission = (USER_PERMISSIONS as readonly Permission[]).includes(permission);
  if (!isUserPermission) {
    if (user.role !== 'user' && session.user.authProvider !== 'github') {
      throw new PermissionDeniedError();
    }
    if (user.role === 'admin') {
      const checkedAt = session.user.github2faCheckedAt;
      const now = Date.now();
      if (
        session.user.github2fa !== true ||
        typeof checkedAt !== 'number' ||
        !Number.isSafeInteger(checkedAt) ||
        checkedAt > now ||
        now - checkedAt > ADMIN_2FA_MAX_AGE_MS
      ) {
        throw new PermissionDeniedError();
      }
    }
  }

  return { userId: user.id, role: user.role };
}

export type AdminAuditValue = string | number | boolean | null;
export type AdminAuditSnapshot = Readonly<Record<string, AdminAuditValue>>;

export interface AdminAuditEntry {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: AdminAuditSnapshot | null;
  after?: AdminAuditSnapshot | null;
}

type AuditClient = Pick<Prisma.TransactionClient, 'adminAuditLog'>;

export class AuditDataRejectedError extends Error {
  constructor() {
    super('Audit data must not contain credentials or raw private configuration');
    this.name = 'AuditDataRejectedError';
  }
}

const AUDIT_ACTIONS = new Set<string>([
  ...Object.values(ROLE_PERMISSIONS).flat(),
  'report.publish',
]);

const AUDIT_ENTITY_TYPES = new Set([
  'bot',
  'bot_version',
  'submission',
  'report',
  'appeal',
  'rule',
  'config',
  'system_config',
  'import_batch',
  'citation',
  'badge',
  'user',
  'user_identity',
  'news_source',
  'news_article',
]);

const AUDIT_STATUSES = new Set<string>([
  ...Object.values(BotStatus),
  ...Object.values(SubmissionStatus),
  ...Object.values(ReportStatus),
  ...Object.values(AppealStatus),
  ...Object.values(NewsArticleStatus),
]);

const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const PARAM_KEY_PATTERN = /^[a-z][a-z0-9_.:-]{0,127}$/;
const SENSITIVE_VALUE_PATTERN =
  /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk[-_](?:live|test|proj)?[-_]?[A-Za-z0-9_-]{8,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i;

type AuditFieldValidator = (value: string | number | boolean) => boolean;

function safeString(value: unknown, maxLength = 256): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    !/[\u0000-\u001f\u007f]/.test(value) &&
    !SENSITIVE_VALUE_PATTERN.test(value)
  );
}

function isIdentifier(value: unknown): value is string {
  return safeString(value, 128) && IDENTIFIER_PATTERN.test(value);
}

function isCode(value: unknown): value is string {
  return safeString(value, 64) && CODE_PATTERN.test(value);
}

function isParamKey(value: unknown): value is string {
  return safeString(value, 128) && PARAM_KEY_PATTERN.test(value);
}

function isOneOf(value: unknown, allowed: ReadonlySet<string>): value is string {
  return safeString(value) && allowed.has(value);
}

function isTimestamp(value: unknown): value is string {
  if (!safeString(value, 64)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}

function isOfficialUrl(value: unknown): value is string {
  if (!safeString(value)) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'x.ai' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname.startsWith('/bot/')
    );
  } catch {
    return false;
  }
}

function isCanonicalKey(value: unknown): value is string {
  if (!safeString(value) || value.startsWith('raw/')) return false;
  try {
    const url = new URL(`https://${value}`);
    return (
      url.hostname.includes('.') &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

const AUDIT_FIELD_VALIDATORS = {
  status: (value) => isOneOf(value, AUDIT_STATUSES),
  previousStatus: (value) => isOneOf(value, AUDIT_STATUSES),
  role: (value) => isOneOf(value, new Set<string>(Object.values(UserRole))),
  previousRole: (value) => isOneOf(value, new Set<string>(Object.values(UserRole))),
  riskLevel: (value) => isOneOf(value, new Set<string>(Object.values(SafetyLevel))),
  provider: (value) => isOneOf(value, new Set<string>(Object.values(AuthProvider))),
  reasonCode: isCode,
  result: (value) => isOneOf(value, new Set(['success', 'failure', 'denied'])),
  locale: (value) => isOneOf(value, new Set(['en', 'zh'])),
  source: (value) => isOneOf(value, new Set<string>(Object.values(BotSource))),
  slug: isIdentifier,
  topic: (value) => isOneOf(value, new Set<string>(Object.values(NewsTopic))),
  trigger: isCode,
  ruleId: isIdentifier,
  versionId: isIdentifier,
  botId: isIdentifier,
  submissionId: isIdentifier,
  reportId: isIdentifier,
  appealId: isIdentifier,
  paramKey: isParamKey,
  canonicalKey: isCanonicalKey,
  officialUrl: isOfficialUrl,
  enabled: (value) => typeof value === 'boolean',
  autoApprove: (value) => typeof value === 'boolean',
  count: (value) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0,
  accountWeight: (value) => value === 0.2 || value === 0.6 || value === 1.0,
  createdAt: isTimestamp,
  updatedAt: isTimestamp,
} satisfies Record<string, AuditFieldValidator>;

const SAFE_AUDIT_FIELDS = new Set(Object.keys(AUDIT_FIELD_VALIDATORS));

function assertSafeAuditSnapshot(value: unknown): void {
  if (value === undefined || value === null) return;
  if (typeof value !== 'object' || Array.isArray(value)) throw new AuditDataRejectedError();

  for (const [key, nested] of Object.entries(value)) {
    const validator = AUDIT_FIELD_VALIDATORS[key as keyof typeof AUDIT_FIELD_VALIDATORS];
    if (!SAFE_AUDIT_FIELDS.has(key) || !validator) throw new AuditDataRejectedError();
    if (nested === null) continue;
    if (
      (typeof nested !== 'string' &&
        typeof nested !== 'number' &&
        typeof nested !== 'boolean') ||
      !validator(nested)
    ) {
      throw new AuditDataRejectedError();
    }
  }
}

function validateAuditEntry(entry: AdminAuditEntry): void {
  if (
    !isIdentifier(entry.actorId) ||
    !AUDIT_ACTIONS.has(entry.action) ||
    !AUDIT_ENTITY_TYPES.has(entry.entityType) ||
    !isIdentifier(entry.entityId)
  ) {
    throw new AuditDataRejectedError();
  }
  assertSafeAuditSnapshot(entry.before);
  assertSafeAuditSnapshot(entry.after);
}

export async function recordAdminAudit(
  client: AuditClient,
  entry: AdminAuditEntry,
): Promise<void> {
  validateAuditEntry(entry);
  await client.adminAuditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: entry.before === null ? Prisma.DbNull : entry.before,
      after: entry.after === null ? Prisma.DbNull : entry.after,
    },
  });
}

export async function withAdminAudit<T>(
  entry: AdminAuditEntry,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  validateAuditEntry(entry);
  return prisma.$transaction(async (tx) => {
    const result = await operation(tx);
    await recordAdminAudit(tx, entry);
    return result;
  });
}
