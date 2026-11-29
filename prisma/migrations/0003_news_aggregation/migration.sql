-- T-14 新闻聚合平台：订阅源 / 文章 / 抓取日志

-- CreateEnum
CREATE TYPE "NewsSourceKind" AS ENUM ('rss', 'api');

-- CreateEnum
CREATE TYPE "NewsTopic" AS ENUM ('bot', 'agent', 'automation', 'general');

-- CreateEnum
CREATE TYPE "NewsArticleStatus" AS ENUM ('approved', 'pending', 'rejected', 'hidden');

-- CreateEnum
CREATE TYPE "NewsFetchStatus" AS ENUM ('success', 'partial', 'failed');

-- CreateTable
CREATE TABLE "news_sources" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_zh" TEXT,
    "kind" "NewsSourceKind" NOT NULL DEFAULT 'rss',
    "feed_url" TEXT NOT NULL,
    "site_url" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "topic_focus" "NewsTopic",
    "config" JSONB,
    "auto_approve" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "fetch_interval_min" INTEGER NOT NULL DEFAULT 60,
    "max_items_per_fetch" INTEGER NOT NULL DEFAULT 20,
    "last_fetched_at" TIMESTAMP(3),
    "last_status" "NewsFetchStatus",
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "news_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "news_articles" (
    "id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "canonical_key" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "image_url" TEXT,
    "author" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "topic" "NewsTopic" NOT NULL DEFAULT 'general',
    "keywords" JSONB NOT NULL DEFAULT '[]',
    "status" "NewsArticleStatus" NOT NULL DEFAULT 'pending',
    "published_at" TIMESTAMP(3) NOT NULL,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "click_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "news_articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "news_fetch_logs" (
    "id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" "NewsFetchStatus" NOT NULL,
    "fetched" INTEGER NOT NULL DEFAULT 0,
    "inserted" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "news_fetch_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "news_sources_slug_key" ON "news_sources"("slug");

-- CreateIndex
CREATE INDEX "news_sources_enabled_idx" ON "news_sources"("enabled");

-- CreateIndex
CREATE INDEX "news_articles_status_published_at_idx" ON "news_articles"("status", "published_at" DESC);

-- CreateIndex
CREATE INDEX "news_articles_topic_status_published_at_idx" ON "news_articles"("topic", "status", "published_at" DESC);

-- CreateIndex
CREATE INDEX "news_articles_source_id_status_idx" ON "news_articles"("source_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "news_articles_source_id_external_id_key" ON "news_articles"("source_id", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX "news_articles_canonical_key_key" ON "news_articles"("canonical_key");

-- CreateIndex
CREATE INDEX "news_fetch_logs_started_at_idx" ON "news_fetch_logs"("started_at" DESC);

-- AddForeignKey
ALTER TABLE "news_articles" ADD CONSTRAINT "news_articles_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "news_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "news_fetch_logs" ADD CONSTRAINT "news_fetch_logs_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "news_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
