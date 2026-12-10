-- 0013: notas fiscais + configuração fiscal da loja
CREATE TABLE "invoices" (
  "id" SERIAL PRIMARY KEY,
  "store_id" INTEGER NOT NULL,
  "sale_id" INTEGER,
  "number" INTEGER,
  "series" TEXT,
  "type" TEXT NOT NULL DEFAULT 'nfce',
  "status" TEXT NOT NULL DEFAULT 'pendente',
  "customer_name" TEXT,
  "customer_document" TEXT,
  "amount_cents" INTEGER NOT NULL DEFAULT 0,
  "items_json" TEXT NOT NULL DEFAULT '[]',
  "emitted_at" BIGINT,
  "created_at" BIGINT NOT NULL
);
CREATE INDEX "invoices_store_id_idx" ON "invoices" ("store_id");

CREATE TABLE "fiscal_configs" (
  "id" SERIAL PRIMARY KEY,
  "store_id" INTEGER NOT NULL,
  "document" TEXT,
  "legal_name" TEXT,
  "address" TEXT,
  "tax_regime" TEXT,
  "state_registration" TEXT,
  "series" TEXT,
  "next_number" INTEGER,
  "created_at" BIGINT NOT NULL,
  "updated_at" BIGINT NOT NULL
);
CREATE INDEX "fiscal_configs_store_id_idx" ON "fiscal_configs" ("store_id");
