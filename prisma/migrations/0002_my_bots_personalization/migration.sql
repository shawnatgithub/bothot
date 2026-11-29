-- CreateTable
CREATE TABLE "user_bot_installations" (
    "user_id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_bot_installations_pkey" PRIMARY KEY ("user_id","bot_id")
);

-- CreateTable
CREATE TABLE "developer_follows" (
    "user_id" TEXT NOT NULL,
    "provider" "AuthProvider" NOT NULL,
    "handle_normalized" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "developer_follows_pkey" PRIMARY KEY ("user_id","provider","handle_normalized")
);

-- CreateIndex
CREATE INDEX "user_bot_installations_bot_id_created_at_idx" ON "user_bot_installations"("bot_id", "created_at");

-- CreateIndex
CREATE INDEX "developer_follows_provider_handle_normalized_idx" ON "developer_follows"("provider", "handle_normalized");

-- AddForeignKey
ALTER TABLE "user_bot_installations" ADD CONSTRAINT "user_bot_installations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_bot_installations" ADD CONSTRAINT "user_bot_installations_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "developer_follows" ADD CONSTRAINT "developer_follows_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
