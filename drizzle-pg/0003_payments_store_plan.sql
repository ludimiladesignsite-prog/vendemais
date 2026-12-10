-- 0003: payments + plano da loja (plan_id)
CREATE TABLE "payments" (
  "id" SERIAL PRIMARY KEY,
  "store_id" INTEGER NOT NULL,
  "plan_id" TEXT NOT NULL,
  "amount_cents" INTEGER NOT NULL,
  "method" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'aguardando_provedor',
  "created_at" BIGINT NOT NULL
);

ALTER TABLE "stores" ADD COLUMN "plan_id" TEXT;
