-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('user', 'ops', 'reviewer', 'admin');

-- CreateEnum
CREATE TYPE "AuthProvider" AS ENUM ('x', 'github');

-- CreateEnum
CREATE TYPE "BotSource" AS ENUM ('official_marketplace', 'github', 'x', 'submission');

-- CreateEnum
CREATE TYPE "BotStatus" AS ENUM ('pending', 'active', 'archived', 'rejected', 'taken_down');

-- CreateEnum
CREATE TYPE "ConnectorScope" AS ENUM ('read', 'write', 'send');

-- CreateEnum
CREATE TYPE "SafetyLevel" AS ENUM ('green', 'yellow', 'gray', 'red');

-- CreateEnum
CREATE TYPE "AuditMode" AS ENUM ('manual', 'auto');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('draft', 'in_review', 'published', 'superseded');

-- CreateEnum
CREATE TYPE "CitationSourceType" AS ENUM ('github', 'x', 'blog', 'reddit');

-- CreateEnum
CREATE TYPE "CollectedVia" AS ENUM ('manual', 'one_off_scrape', 'api', 'crawler');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('pending', 'approved', 'rejected', 'duplicate');

-- CreateEnum
CREATE TYPE "EntryType" AS ENUM ('organic', 'direct');

-- CreateEnum
CREATE TYPE "BoardType" AS ENUM ('all_time', 'new', 'trending', 'trending_simple', 'category');

-- CreateEnum
CREATE TYPE "SnapshotTriggerType" AS ENUM ('daily', 'archived', 'escalated', 'taken_down');

-- CreateEnum
CREATE TYPE "AppealStatus" AS ENUM ('open', 'upheld', 'revised', 'superseded');

-- CreateEnum
CREATE TYPE "AppealSupersededReason" AS ENUM ('config_changed', 'archived', 'taken_down');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'user',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_identities" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "provider" "AuthProvider" NOT NULL,
    "provider_user_id" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "account_created_at" TIMESTAMP(3),
    "account_weight" DOUBLE PRECISION NOT NULL DEFAULT 0.2,
    "linked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bots" (
    "id" TEXT NOT NULL,
    "official_url" TEXT NOT NULL,
    "canonical_key" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "summary_en" TEXT NOT NULL,
    "summary_zh" TEXT,
    "summary_zh_proofread" BOOLEAN NOT NULL DEFAULT false,
    "author_handle" TEXT,
    "author_github" TEXT,
    "has_routine" BOOLEAN NOT NULL DEFAULT false,
    "source" "BotSource" NOT NULL,
    "status" "BotStatus" NOT NULL DEFAULT 'pending',
    "first_cited_at" TIMESTAMP(3),
    "collected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMP(3),
    "taken_down_at" TIMESTAMP(3),
    "taken_down_reason" TEXT,
    "current_version_id" TEXT,

    CONSTRAINT "bots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bot_url_aliases" (
    "id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "alias_url" TEXT NOT NULL,

    CONSTRAINT "bot_url_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bot_versions" (
    "id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "raw_storage_key" TEXT,
    "raw_expires_at" TIMESTAMP(3),
    "raw_deleted_at" TIMESTAMP(3),

    CONSTRAINT "bot_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connectors" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "risk_rule" TEXT,
    "icon" TEXT NOT NULL,

    CONSTRAINT "connectors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bot_connectors" (
    "bot_id" TEXT NOT NULL,
    "connector_id" TEXT NOT NULL,
    "scope" "ConnectorScope" NOT NULL DEFAULT 'read',

    CONSTRAINT "bot_connectors_pkey" PRIMARY KEY ("bot_id","connector_id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_zh" TEXT NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bot_categories" (
    "bot_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,

    CONSTRAINT "bot_categories_pkey" PRIMARY KEY ("bot_id","category_id")
);

-- CreateTable
CREATE TABLE "verification_reports" (
    "id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "bot_version_id" TEXT NOT NULL,
    "safety_level" "SafetyLevel" NOT NULL,
    "sub_tags" JSONB NOT NULL DEFAULT '[]',
    "rule_hits" JSONB NOT NULL DEFAULT '[]',
    "audit_mode" "AuditMode" NOT NULL DEFAULT 'manual',
    "reviewer_a_id" TEXT,
    "reviewer_b_id" TEXT,
    "sampled" BOOLEAN NOT NULL DEFAULT false,
    "zh_proofread" BOOLEAN NOT NULL DEFAULT false,
    "status" "ReportStatus" NOT NULL DEFAULT 'draft',
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "scanned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMP(3),

    CONSTRAINT "verification_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appeals" (
    "id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "report_id" TEXT NOT NULL,
    "bot_version_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "x_handle" TEXT NOT NULL,
    "contact_email" TEXT,
    "rule_ids" TEXT[],
    "reason" TEXT NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" "AppealStatus" NOT NULL DEFAULT 'open',
    "superseded_reason" "AppealSupersededReason",
    "resolution_en" TEXT,
    "resolution_zh" TEXT,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_at" TIMESTAMP(3) NOT NULL,
    "resolved_at" TIMESTAMP(3),
    "resolved_by" TEXT,

    CONSTRAINT "appeals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "citation_signals" (
    "id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "source_type" "CitationSourceType" NOT NULL,
    "source_url" TEXT NOT NULL,
    "citer_handle" TEXT NOT NULL,
    "is_self_citation" BOOLEAN NOT NULL DEFAULT false,
    "is_team_citation" BOOLEAN NOT NULL DEFAULT false,
    "cited_at" TIMESTAMP(3) NOT NULL,
    "detected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "collected_via" "CollectedVia" NOT NULL,
    "collected_by" TEXT,

    CONSTRAINT "citation_signals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submissions" (
    "id" TEXT NOT NULL,
    "submitted_url" TEXT NOT NULL,
    "canonical_key" TEXT NOT NULL,
    "submitter_user_id" TEXT NOT NULL,
    "is_team_member" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "citation_urls" JSONB NOT NULL DEFAULT '[]',
    "status" "SubmissionStatus" NOT NULL DEFAULT 'pending',
    "reject_reason" TEXT,
    "bot_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(3),
    "reviewed_by" TEXT,

    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "in_site_votes" (
    "id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "account_weight" DOUBLE PRECISION NOT NULL,
    "nav_source" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "in_site_votes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookmarks" (
    "user_id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bookmarks_pkey" PRIMARY KEY ("user_id","bot_id")
);

-- CreateTable
CREATE TABLE "outbound_click_events" (
    "id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "user_id" TEXT,
    "session_id" TEXT,
    "ip_hash" TEXT NOT NULL,
    "entry_type" "EntryType" NOT NULL,
    "source_page" TEXT NOT NULL,
    "board_type" TEXT,
    "rank_position" INTEGER,
    "locale" TEXT NOT NULL,
    "referrer" TEXT,
    "is_duplicate" BOOLEAN NOT NULL DEFAULT false,
    "is_excluded" BOOLEAN NOT NULL DEFAULT false,
    "exclude_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbound_click_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "in_site_metrics_daily" (
    "bot_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "organic_outbound_clicks" INTEGER NOT NULL DEFAULT 0,
    "direct_outbound_clicks" INTEGER NOT NULL DEFAULT 0,
    "raw_upvotes" INTEGER NOT NULL DEFAULT 0,
    "weighted_upvotes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "bookmarks" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "in_site_metrics_daily_pkey" PRIMARY KEY ("bot_id","date")
);

-- CreateTable
CREATE TABLE "snapshot_revisions" (
    "snapshot_date" DATE NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "trigger_type" "SnapshotTriggerType" NOT NULL,
    "trigger_bot_id" TEXT,
    "triggered_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "snapshot_revisions_pkey" PRIMARY KEY ("snapshot_date","revision")
);

-- CreateTable
CREATE TABLE "rankings_snapshot" (
    "snapshot_date" DATE NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "board_type" "BoardType" NOT NULL,
    "category_key" TEXT NOT NULL DEFAULT '_all',
    "bot_id" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "display_score" INTEGER NOT NULL,
    "rank" INTEGER,
    "safety_level" "SafetyLevel" NOT NULL,
    "rank_delta_7d" INTEGER,
    "new_citations_7d" INTEGER,
    "params_version" TEXT NOT NULL,

    CONSTRAINT "rankings_snapshot_pkey" PRIMARY KEY ("snapshot_date","revision","board_type","category_key","bot_id")
);

-- CreateTable
CREATE TABLE "ranking_params" (
    "version" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "created_by" TEXT NOT NULL,

    CONSTRAINT "ranking_params_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "admin_audit_log" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_configs" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_configs_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "user_identities_user_id_idx" ON "user_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_identities_provider_provider_user_id_key" ON "user_identities"("provider", "provider_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "bots_official_url_key" ON "bots"("official_url");

-- CreateIndex
CREATE UNIQUE INDEX "bots_canonical_key_key" ON "bots"("canonical_key");

-- CreateIndex
CREATE UNIQUE INDEX "bots_slug_key" ON "bots"("slug");

-- CreateIndex
CREATE INDEX "bots_status_idx" ON "bots"("status");

-- CreateIndex
CREATE INDEX "bots_first_cited_at_idx" ON "bots"("first_cited_at");

-- CreateIndex
CREATE UNIQUE INDEX "bot_url_aliases_alias_url_key" ON "bot_url_aliases"("alias_url");

-- CreateIndex
CREATE INDEX "bot_url_aliases_bot_id_idx" ON "bot_url_aliases"("bot_id");

-- CreateIndex
CREATE INDEX "bot_versions_bot_id_idx" ON "bot_versions"("bot_id");

-- CreateIndex
CREATE INDEX "bot_versions_raw_expires_at_idx" ON "bot_versions"("raw_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "connectors_key_key" ON "connectors"("key");

-- CreateIndex
CREATE UNIQUE INDEX "categories_key_key" ON "categories"("key");

-- CreateIndex
CREATE INDEX "verification_reports_bot_id_is_current_idx" ON "verification_reports"("bot_id", "is_current");

-- CreateIndex
CREATE INDEX "verification_reports_status_idx" ON "verification_reports"("status");

-- CreateIndex
CREATE INDEX "appeals_bot_id_status_idx" ON "appeals"("bot_id", "status");

-- CreateIndex
CREATE INDEX "appeals_due_at_idx" ON "appeals"("due_at");

-- CreateIndex
CREATE UNIQUE INDEX "citation_signals_source_url_key" ON "citation_signals"("source_url");

-- CreateIndex
CREATE INDEX "citation_signals_bot_id_source_type_idx" ON "citation_signals"("bot_id", "source_type");

-- CreateIndex
CREATE INDEX "citation_signals_cited_at_idx" ON "citation_signals"("cited_at");

-- CreateIndex
CREATE INDEX "submissions_status_created_at_idx" ON "submissions"("status", "created_at");

-- CreateIndex
CREATE INDEX "submissions_canonical_key_idx" ON "submissions"("canonical_key");

-- CreateIndex
CREATE INDEX "in_site_votes_bot_id_idx" ON "in_site_votes"("bot_id");

-- CreateIndex
CREATE UNIQUE INDEX "in_site_votes_bot_id_user_id_key" ON "in_site_votes"("bot_id", "user_id");

-- CreateIndex
CREATE INDEX "outbound_click_events_created_at_entry_type_is_excluded_is__idx" ON "outbound_click_events"("created_at", "entry_type", "is_excluded", "is_duplicate");

-- CreateIndex
CREATE INDEX "outbound_click_events_bot_id_created_at_idx" ON "outbound_click_events"("bot_id", "created_at");

-- CreateIndex
CREATE INDEX "rankings_snapshot_board_type_snapshot_date_revision_rank_idx" ON "rankings_snapshot"("board_type", "snapshot_date", "revision", "rank");

-- CreateIndex
CREATE INDEX "admin_audit_log_entity_type_entity_id_idx" ON "admin_audit_log"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "admin_audit_log_created_at_idx" ON "admin_audit_log"("created_at");

-- AddForeignKey
ALTER TABLE "user_identities" ADD CONSTRAINT "user_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bot_url_aliases" ADD CONSTRAINT "bot_url_aliases_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bot_versions" ADD CONSTRAINT "bot_versions_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bot_connectors" ADD CONSTRAINT "bot_connectors_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bot_connectors" ADD CONSTRAINT "bot_connectors_connector_id_fkey" FOREIGN KEY ("connector_id") REFERENCES "connectors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bot_categories" ADD CONSTRAINT "bot_categories_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bot_categories" ADD CONSTRAINT "bot_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_bot_version_id_fkey" FOREIGN KEY ("bot_version_id") REFERENCES "bot_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_reviewer_a_id_fkey" FOREIGN KEY ("reviewer_a_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_reviewer_b_id_fkey" FOREIGN KEY ("reviewer_b_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "verification_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_bot_version_id_fkey" FOREIGN KEY ("bot_version_id") REFERENCES "bot_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citation_signals" ADD CONSTRAINT "citation_signals_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citation_signals" ADD CONSTRAINT "citation_signals_collected_by_fkey" FOREIGN KEY ("collected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_submitter_user_id_fkey" FOREIGN KEY ("submitter_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "in_site_votes" ADD CONSTRAINT "in_site_votes_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "in_site_votes" ADD CONSTRAINT "in_site_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookmarks" ADD CONSTRAINT "bookmarks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookmarks" ADD CONSTRAINT "bookmarks_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_click_events" ADD CONSTRAINT "outbound_click_events_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_click_events" ADD CONSTRAINT "outbound_click_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "in_site_metrics_daily" ADD CONSTRAINT "in_site_metrics_daily_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rankings_snapshot" ADD CONSTRAINT "rankings_snapshot_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_log" ADD CONSTRAINT "admin_audit_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
