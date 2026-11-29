import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ deleteObject: vi.fn(), getObject: vi.fn() }));
vi.mock('@/lib/storage', () => ({
  getRawStorage: () => ({ delete: boundary.deleteObject, get: boundary.getObject }),
}));

const database = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  botVersion: { findMany: vi.fn(), updateMany: vi.fn() },
  outboundClickEvent: { findMany: vi.fn(), deleteMany: vi.fn() },
  inSiteMetricsDaily: { upsert: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import {
  cleanupOutboundEvents,
  cleanupRawObjects,
  subtractUtcCalendarMonths,
} from '../../../src/lib/tracking/cleanup';

const now = new Date('2026-08-31T12:00:00Z');

beforeEach(() => {
  vi.resetAllMocks();
  database.$transaction.mockImplementation(async (operation) => operation(database));
  database.$queryRaw.mockResolvedValue([]);
  database.botVersion.findMany.mockResolvedValue([]);
  database.botVersion.updateMany.mockResolvedValue({ count: 1 });
  database.outboundClickEvent.findMany.mockResolvedValue([]);
  database.outboundClickEvent.deleteMany.mockResolvedValue({ count: 0 });
  boundary.deleteObject.mockResolvedValue(undefined);
  boundary.getObject.mockResolvedValue(null);
});

describe('tracking cleanup', () => {
  it('subtracts UTC calendar months with end-of-month clamping', () => {
    expect(subtractUtcCalendarMonths(now, 6).toISOString()).toBe(
      '2026-02-28T12:00:00.000Z',
    );
    expect(
      subtractUtcCalendarMonths(new Date('2024-08-31T00:00:00Z'), 6).toISOString(),
    ).toBe('2024-02-29T00:00:00.000Z');
  });

  it('acquires the raw cleanup lock before scanning a fixed-size candidate batch', async () => {
    await expect(cleanupRawObjects({ now })).resolves.toEqual({
      scanned: 0,
      deleted: 0,
      skipped: 0,
      failed: 0,
    });

    expect(database.$queryRaw.mock.calls[0][1]).toBe(0x434c4550n);
    expect(database.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      database.botVersion.findMany.mock.invocationCallOrder[0],
    );
    expect(database.botVersion.findMany).toHaveBeenCalledWith({
      where: {
        rawStorageKey: { not: null },
        rawDeletedAt: null,
        OR: [
          { rawExpiresAt: { lte: now } },
          { fetchedAt: { lte: new Date('2026-03-04T12:00:00.000Z') } },
        ],
      },
      orderBy: { fetchedAt: 'asc' },
      take: 100,
      select: {
        id: true,
        rawStorageKey: true,
        fetchedAt: true,
        appeals: { where: { status: 'open' }, select: { id: true }, take: 1 },
      },
    });
  });

  it('skips ordinary expiry while an appeal remains open', async () => {
    database.botVersion.findMany.mockResolvedValue([
      {
        id: 'v1',
        rawStorageKey: 'raw/bot/v1',
        fetchedAt: now,
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [{ id: 'appeal-1' }],
      },
    ]);

    await expect(cleanupRawObjects({ now })).resolves.toEqual({
      scanned: 1,
      deleted: 0,
      skipped: 1,
      failed: 0,
    });
    expect(boundary.deleteObject).not.toHaveBeenCalled();
    expect(database.botVersion.updateMany).not.toHaveBeenCalled();
  });

  it('applies the 180-day hard cap even while an appeal is open', async () => {
    database.botVersion.findMany.mockResolvedValue([
      {
        id: 'v1',
        rawStorageKey: 'raw/bot/v1',
        fetchedAt: new Date('2026-03-04T12:00:00.000Z'),
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [{ id: 'appeal-1' }],
      },
    ]);

    await expect(cleanupRawObjects({ now })).resolves.toEqual({
      scanned: 1,
      deleted: 1,
      skipped: 0,
      failed: 0,
    });
    expect(boundary.deleteObject).toHaveBeenCalledWith('raw/bot/v1');
  });

  it('keeps metadata intact when storage deletion fails and retries later', async () => {
    database.botVersion.findMany.mockResolvedValue([
      {
        id: 'v1',
        rawStorageKey: 'raw/bot/v1',
        fetchedAt: now,
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [],
      },
    ]);
    boundary.deleteObject
      .mockRejectedValueOnce(new Error('storage down'))
      .mockResolvedValueOnce(undefined);

    await expect(cleanupRawObjects({ now })).resolves.toEqual({
      scanned: 1,
      deleted: 0,
      skipped: 0,
      failed: 1,
    });
    expect(database.botVersion.updateMany).not.toHaveBeenCalled();

    await expect(cleanupRawObjects({ now })).resolves.toEqual({
      scanned: 1,
      deleted: 1,
      skipped: 0,
      failed: 0,
    });
    expect(database.botVersion.updateMany).toHaveBeenCalledWith({
      where: { id: 'v1', rawStorageKey: 'raw/bot/v1', rawDeletedAt: null },
      data: { rawDeletedAt: now, rawStorageKey: null },
    });
  });

  it('keeps metadata when the object remains readable after deletion', async () => {
    database.botVersion.findMany.mockResolvedValue([
      {
        id: 'v1',
        rawStorageKey: 'raw/bot/v1',
        fetchedAt: now,
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [],
      },
    ]);
    boundary.getObject.mockResolvedValue('private configuration');

    await expect(cleanupRawObjects({ now })).resolves.toEqual({
      scanned: 1,
      deleted: 0,
      skipped: 0,
      failed: 1,
    });
    expect(database.botVersion.updateMany).not.toHaveBeenCalled();
  });

  it('keeps metadata when the object cannot be read after deletion', async () => {
    database.botVersion.findMany.mockResolvedValue([
      {
        id: 'v1',
        rawStorageKey: 'raw/bot/v1',
        fetchedAt: now,
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [],
      },
    ]);
    boundary.getObject.mockRejectedValue(new Error('storage unreadable'));

    await expect(cleanupRawObjects({ now })).resolves.toEqual({
      scanned: 1,
      deleted: 0,
      skipped: 0,
      failed: 1,
    });
    expect(database.botVersion.updateMany).not.toHaveBeenCalled();
  });

  it('continues the batch after one storage deletion fails', async () => {
    database.botVersion.findMany.mockResolvedValue([
      {
        id: 'v1',
        rawStorageKey: 'raw/bot/v1',
        fetchedAt: now,
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [],
      },
      {
        id: 'v2',
        rawStorageKey: 'raw/bot/v2',
        fetchedAt: now,
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [],
      },
    ]);
    boundary.deleteObject
      .mockRejectedValueOnce(new Error('storage down'))
      .mockResolvedValueOnce(undefined);

    await expect(cleanupRawObjects({ now })).resolves.toEqual({
      scanned: 2,
      deleted: 1,
      skipped: 0,
      failed: 1,
    });
    expect(boundary.deleteObject).toHaveBeenCalledTimes(2);
    expect(database.botVersion.updateMany).toHaveBeenCalledTimes(1);
    expect(database.botVersion.updateMany).toHaveBeenCalledWith({
      where: { id: 'v2', rawStorageKey: 'raw/bot/v2', rawDeletedAt: null },
      data: { rawDeletedAt: now, rawStorageKey: null },
    });
  });

  it('propagates metadata update failure so the transaction can roll back', async () => {
    database.botVersion.findMany.mockResolvedValue([
      {
        id: 'v1',
        rawStorageKey: 'raw/bot/v1',
        fetchedAt: now,
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [],
      },
    ]);
    database.botVersion.updateMany.mockRejectedValue(new Error('database detail'));

    await expect(cleanupRawObjects({ now })).rejects.toThrow('database detail');
    expect(boundary.deleteObject).toHaveBeenCalledWith('raw/bot/v1');
  });

  it('does not report a deletion when the conditional metadata update loses a race', async () => {
    database.botVersion.findMany.mockResolvedValue([
      {
        id: 'v1',
        rawStorageKey: 'raw/bot/v1',
        fetchedAt: now,
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [],
      },
    ]);
    database.botVersion.updateMany.mockResolvedValue({ count: 0 });

    await expect(cleanupRawObjects({ now })).resolves.toEqual({
      scanned: 1,
      deleted: 0,
      skipped: 0,
      failed: 0,
    });
  });

  it('deletes the storage object before clearing its database metadata', async () => {
    database.botVersion.findMany.mockResolvedValue([
      {
        id: 'v1',
        rawStorageKey: 'raw/bot/v1',
        fetchedAt: now,
        rawExpiresAt: new Date('2026-08-01T00:00:00Z'),
        appeals: [],
      },
    ]);

    await cleanupRawObjects({ now });

    expect(boundary.deleteObject.mock.invocationCallOrder[0]).toBeLessThan(
      database.botVersion.updateMany.mock.invocationCallOrder[0],
    );
  });

  it('deletes at most 1000 expired events without reaggregation', async () => {
    database.outboundClickEvent.findMany.mockResolvedValue([{ id: 'e1' }, { id: 'e2' }]);
    database.outboundClickEvent.deleteMany.mockResolvedValue({ count: 2 });

    await expect(cleanupOutboundEvents({ now })).resolves.toEqual({
      scanned: 2,
      deleted: 2,
    });
    expect(database.$queryRaw.mock.calls[0][1]).toBe(0x434c4556n);
    expect(database.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      database.outboundClickEvent.findMany.mock.invocationCallOrder[0],
    );
    expect(database.outboundClickEvent.findMany).toHaveBeenCalledWith({
      where: { createdAt: { lte: new Date('2026-02-28T12:00:00.000Z') } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 1000,
      select: { id: true },
    });
    expect(database.outboundClickEvent.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['e1', 'e2'] } },
    });
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });

  it('does not issue an event deletion when no rows are expired', async () => {
    await expect(cleanupOutboundEvents({ now })).resolves.toEqual({
      scanned: 0,
      deleted: 0,
    });
    expect(database.outboundClickEvent.deleteMany).not.toHaveBeenCalled();
  });

  it('uses the current time when cleanup options omit it', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    try {
      await cleanupRawObjects();
      expect(database.botVersion.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [
              { rawExpiresAt: { lte: now } },
              { fetchedAt: { lte: new Date('2026-03-04T12:00:00.000Z') } },
            ],
          }),
        }),
      );

      await cleanupOutboundEvents();
      expect(database.outboundClickEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { createdAt: { lte: new Date('2026-02-28T12:00:00.000Z') } },
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
