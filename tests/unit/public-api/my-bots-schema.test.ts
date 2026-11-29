import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const schema = readFileSync(resolve(root, 'prisma/schema.prisma'), 'utf8');
const migration = readFileSync(
  resolve(root, 'prisma/migrations/0002_my_bots_personalization/migration.sql'),
  'utf8',
);

describe('MyBots personalization schema artifacts', () => {
  it('adds both user relations and the Bot installation relation without replacing existing relations', () => {
    const user = schema.match(/model User \{[\s\S]*?\n\}/)?.[0] ?? '';
    const bot = schema.match(/model Bot \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(user).toMatch(/installations\s+UserBotInstallation\[\]/);
    expect(user).toMatch(/developerFollows\s+DeveloperFollow\[\]/);
    expect(user).toMatch(/bookmarks\s+Bookmark\[\]/);
    expect(bot).toMatch(/installations\s+UserBotInstallation\[\]/);
    expect(bot).toMatch(/bookmarks\s+Bookmark\[\]/);
  });

  it('defines the exact installation and developer-follow models', () => {
    expect(schema).toContain(`model UserBotInstallation {
  userId  String   @map("user_id")
  botId   String   @map("bot_id")
  createdAt DateTime @default(now()) @map("created_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  bot  Bot  @relation(fields: [botId], references: [id], onDelete: Cascade)

  @@id([userId, botId])
  @@index([botId, createdAt])
  @@map("user_bot_installations")
}`);
    expect(schema).toContain(`model DeveloperFollow {
  userId          String       @map("user_id")
  provider        AuthProvider
  handleNormalized String      @map("handle_normalized")
  createdAt       DateTime     @default(now()) @map("created_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, provider, handleNormalized])
  @@index([provider, handleNormalized])
  @@map("developer_follows")
}`);
  });

  it('ships a migration with matching tables, composite keys, indexes, and cascading foreign keys', () => {
    expect(migration).toContain('CREATE TABLE "user_bot_installations"');
    expect(migration).toContain('PRIMARY KEY ("user_id","bot_id")');
    expect(migration).toContain('CREATE INDEX "user_bot_installations_bot_id_created_at_idx"');
    expect(migration).toContain('"user_bot_installations_user_id_fkey"');
    expect(migration).toContain('"user_bot_installations_bot_id_fkey"');
    expect(migration).toContain('CREATE TABLE "developer_follows"');
    expect(migration).toContain('"handle_normalized" TEXT NOT NULL');
    expect(migration).toContain('"provider" "AuthProvider" NOT NULL');
    expect(migration).toContain('PRIMARY KEY ("user_id","provider","handle_normalized")');
    expect(migration).toContain('CREATE INDEX "developer_follows_provider_handle_normalized_idx"');
    expect(migration).toContain('"developer_follows_user_id_fkey"');
    expect(migration.match(/ON DELETE CASCADE ON UPDATE CASCADE/g)).toHaveLength(3);
    expect(migration).not.toMatch(/^\s*(INSERT|DELETE|DROP|TRUNCATE)\b/im);
    expect(migration).not.toMatch(/^\s*UPDATE\s+"/im);
  });
});
