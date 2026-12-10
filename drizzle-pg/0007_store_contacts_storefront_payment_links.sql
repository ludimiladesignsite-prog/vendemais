-- 0007: contatos da loja, vitrine e links de pagamento
ALTER TABLE "stores" ADD COLUMN "instagram" TEXT;
ALTER TABLE "stores" ADD COLUMN "whatsapp" TEXT;
ALTER TABLE "stores" ADD COLUMN "pix_key" TEXT;
ALTER TABLE "stores" ADD COLUMN "card_link" TEXT;
ALTER TABLE "stores" ADD COLUMN "banner_blob_key" TEXT;
ALTER TABLE "stores" ADD COLUMN "announcement" TEXT;

CREATE TABLE "payment_links" (
  "id" SERIAL PRIMARY KEY,
  "store_id" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "amount_cents" INTEGER NOT NULL,
  "method" TEXT NOT NULL,
  "created_at" BIGINT NOT NULL
);
