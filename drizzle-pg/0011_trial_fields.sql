-- 0011: trial da loja (10 minutos, uma única vez)
ALTER TABLE "stores" ADD COLUMN "trial_ends_at" BIGINT;
ALTER TABLE "stores" ADD COLUMN "trial_used" INTEGER NOT NULL DEFAULT 0;
