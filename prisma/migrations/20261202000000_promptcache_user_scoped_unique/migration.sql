-- Prompt cache uniqueness must be scoped per user, not global.
-- Two different users typing the exact same prompt must both get their own row.

-- Make this migration self-sufficient for databases where the table was created
-- outside the migration history (0_init predates PromptCache).
CREATE TABLE IF NOT EXISTS "PromptCache" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "promptText" TEXT NOT NULL,
    "promptHash" TEXT NOT NULL,
    "generatedCode" TEXT NOT NULL,
    "canvas_nodes" JSONB,
    "canvas_edges" JSONB,
    "usageCount" INTEGER NOT NULL DEFAULT 1,
    "lastUsed" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromptCache_pkey" PRIMARY KEY ("id")
);

-- Remove the old global unique constraint on promptHash.
DROP INDEX IF EXISTS "PromptCache_promptHash_key";

-- Remove the now-redundant single-column indexes.
DROP INDEX IF EXISTS "PromptCache_promptHash_idx";
DROP INDEX IF EXISTS "PromptCache_userId_idx";

-- Add per-user uniqueness. This index also serves userId-prefix lookups.
CREATE UNIQUE INDEX IF NOT EXISTS "PromptCache_userId_promptHash_key"
    ON "PromptCache"("userId", "promptHash");
