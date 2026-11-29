import { Prisma } from '@/generated/prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AuditDataRejectedError,
  recordAdminAudit,
  withAdminAudit,
} from '../../src/lib/rbac';

const prismaMock = vi.hoisted(() => ({
  adminAuditLog: { create: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ prisma: prismaMock }));
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));

const entry = {
  actorId: 'admin-1',
  action: 'bot.takedown',
  entityType: 'bot',
  entityId: 'bot-1',
  before: { status: 'active' },
  after: { status: 'taken_down' },
};

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(
    async (callback: (tx: typeof prismaMock) => Promise<unknown>) => callback(prismaMock),
  );
});

describe('recordAdminAudit', () => {
  it('writes only the declared audit fields', async () => {
    prismaMock.adminAuditLog.create.mockResolvedValueOnce({ id: 'audit-1' });

    await recordAdminAudit(prismaMock, entry);

    expect(prismaMock.adminAuditLog.create).toHaveBeenCalledWith({ data: entry });
    expect(prismaMock.adminAuditLog.create.mock.calls[0][0].data).toEqual({
      actorId: 'admin-1',
      action: 'bot.takedown',
      entityType: 'bot',
      entityId: 'bot-1',
      before: { status: 'active' },
      after: { status: 'taken_down' },
    });
  });

  it('accepts a transaction client and nullable before/after values', async () => {
    const tx = { adminAuditLog: { create: vi.fn().mockResolvedValue({ id: 'audit-2' }) } };

    await recordAdminAudit(tx, { ...entry, before: null, after: null });

    expect(tx.adminAuditLog.create).toHaveBeenCalledWith({
      data: { ...entry, before: Prisma.DbNull, after: Prisma.DbNull },
    });
  });

  it('accepts allowlisted scalar audit fields', async () => {
    const snapshot = {
      status: 'active',
      reasonCode: 'ops_request',
      count: 2,
      enabled: true,
      updatedAt: null,
    };

    await recordAdminAudit(prismaMock, { ...entry, after: snapshot });

    expect(prismaMock.adminAuditLog.create).toHaveBeenCalledWith({
      data: { ...entry, after: snapshot },
    });
  });

  it('accepts field-specific enum, identifier, URL, and numeric audit values', async () => {
    const snapshot = {
      status: 'active',
      previousStatus: 'pending',
      role: 'reviewer',
      previousRole: 'user',
      riskLevel: 'yellow',
      provider: 'github',
      reasonCode: 'ops_request',
      result: 'success',
      locale: 'zh',
      source: 'submission',
      ruleId: 'rule-1',
      versionId: 'version-1',
      botId: 'bot-1',
      submissionId: 'submission-1',
      reportId: 'report-1',
      appealId: 'appeal-1',
      paramKey: 'ranking_params.weights',
      canonicalKey: 'x.ai/bot/alpha',
      officialUrl: 'https://x.ai/bot/alpha',
      enabled: false,
      count: 0,
      accountWeight: 0.6,
      createdAt: '2026-11-24T00:00:00.000Z',
      updatedAt: null,
    };

    await recordAdminAudit(prismaMock, { ...entry, after: snapshot });

    expect(prismaMock.adminAuditLog.create).toHaveBeenCalledWith({
      data: { ...entry, after: snapshot },
    });
  });

  it.each([
    { after: { result: 'private SKILL.md contents' } },
    { after: { source: 'private SKILL.md contents' } },
    { after: { reasonCode: 'sk_live_private_value' } },
    { after: { officialUrl: 'https://user:password@x.ai/bot/alpha' } },
    { after: { officialUrl: 'https://x.ai/bot/alpha?token=private' } },
    { after: { canonicalKey: 'raw/bot/version' } },
    { after: { role: 'owner' } },
    { after: { provider: 'gitlab' } },
    { after: { locale: 'fr' } },
    { after: { status: 'private configuration text' } },
    { after: { paramKey: 'private configuration text' } },
    { after: { enabled: 'true' } },
    { after: { count: -1 } },
    { after: { count: 1.5 } },
    { after: { accountWeight: 0.5 } },
    { after: { createdAt: 'yesterday' } },
    { actorId: 'admin user' },
    { actorId: 'ghp_1234567890abcdefghijklmnopqrstuvwxyz' },
    { action: 'private configuration text' },
    { entityType: 'private configuration text' },
    { entityId: 'raw/bot/version' },
  ])('rejects unsafe values hidden in allowlisted fields or metadata', async (unsafe) => {
    await expect(
      recordAdminAudit(prismaMock, { ...entry, ...unsafe } as typeof entry),
    ).rejects.toBeInstanceOf(AuditDataRejectedError);
    expect(prismaMock.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    { after: { access_token: 'do-not-store' } },
    { after: { nested: { refresh_token: 'do-not-store' } } },
    { before: { raw_storage_key: 'raw/bot/version' } },
    { after: { clientSecret: 'do-not-store' } },
    { after: { prompt: 'private configuration text' } },
    { after: { value: 'raw prompt text' } },
    { after: { content: 'private SKILL.md text' } },
    { after: { apiKey: 'do-not-store' } },
    { after: { nested: { status: 'active' } } },
    { after: ['raw configuration text'] },
    { after: { status: 'x'.repeat(257) } },
    { after: { count: Number.NaN } },
  ])('rejects credential, raw-configuration, or non-allowlisted audit data', async (unsafe) => {
    await expect(
      recordAdminAudit(prismaMock, { ...entry, ...unsafe } as typeof entry),
    ).rejects.toBeInstanceOf(AuditDataRejectedError);
    expect(prismaMock.adminAuditLog.create).not.toHaveBeenCalled();
  });
});

describe('withAdminAudit', () => {
  it('runs the operation and audit insert in one transaction', async () => {
    const operation = vi.fn(async (tx: Prisma.TransactionClient) => {
      expect(tx).toBe(prismaMock);
      return { id: 'bot-1', status: 'taken_down' };
    });
    prismaMock.adminAuditLog.create.mockResolvedValueOnce({ id: 'audit-1' });

    await expect(withAdminAudit(entry, operation)).resolves.toEqual({
      id: 'bot-1',
      status: 'taken_down',
    });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(prismaMock.adminAuditLog.create).toHaveBeenCalledTimes(1);
    expect(operation.mock.invocationCallOrder[0]).toBeLessThan(
      prismaMock.adminAuditLog.create.mock.invocationCallOrder[0],
    );
  });

  it('does not write an audit entry when the operation fails', async () => {
    const failure = new Error('operation failed');
    const operation = vi.fn().mockRejectedValueOnce(failure);

    await expect(withAdminAudit(entry, operation)).rejects.toBe(failure);
    expect(prismaMock.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it('propagates audit failures so the transaction cannot report success', async () => {
    const failure = new Error('audit insert failed');
    prismaMock.adminAuditLog.create.mockRejectedValueOnce(failure);

    await expect(withAdminAudit(entry, async () => 'updated')).rejects.toBe(failure);
  });

  it('rejects invalid audit metadata before running the operation', async () => {
    const operation = vi.fn(async () => 'updated');

    await expect(
      withAdminAudit({ ...entry, action: 'private configuration text' }, operation),
    ).rejects.toBeInstanceOf(AuditDataRejectedError);
    expect(operation).not.toHaveBeenCalled();
  });

  it('validates audit data before running the operation', async () => {
    const operation = vi.fn(async () => 'updated');

    await expect(
      withAdminAudit({ ...entry, after: { access_token: 'do-not-store' } }, operation),
    ).rejects.toBeInstanceOf(AuditDataRejectedError);
    expect(operation).not.toHaveBeenCalled();
  });
});
