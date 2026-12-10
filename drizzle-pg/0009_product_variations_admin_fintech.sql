-- 0009: variações do produto + fintech da administradora
ALTER TABLE "products" ADD COLUMN "featured" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "products" ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "products" ADD COLUMN "category" TEXT;
ALTER TABLE "products" ADD COLUMN "color" TEXT;
ALTER TABLE "products" ADD COLUMN "size" TEXT;
ALTER TABLE "products" ADD COLUMN "sku" TEXT;
ALTER TABLE "products" ADD COLUMN "description" TEXT;
ALTER TABLE "products" ADD COLUMN "cost_cents" INTEGER;

CREATE TABLE "admin_settings" (
  "id" SERIAL PRIMARY KEY,
  "provider" TEXT NOT NULL DEFAULT 'InfinityPay',
  "account_name" TEXT,
  "account_email" TEXT,
  "pix_key" TEXT,
  "payment_link" TEXT,
  "account_id" TEXT,
  "connected" INTEGER NOT NULL DEFAULT 0,
  "updated_at" BIGINT NOT NULL
);
