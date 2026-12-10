-- 0002: products e sales
CREATE TABLE "products" (
  "id" SERIAL PRIMARY KEY,
  "store_id" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "price_cents" INTEGER NOT NULL,
  "stock" INTEGER NOT NULL DEFAULT 0,
  "low_stock_threshold" INTEGER NOT NULL DEFAULT 3,
  "image_blob_key" TEXT,
  "created_at" BIGINT NOT NULL
);

CREATE TABLE "sales" (
  "id" SERIAL PRIMARY KEY,
  "store_id" INTEGER NOT NULL,
  "product_id" INTEGER NOT NULL,
  "product_name" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price_cents" INTEGER NOT NULL,
  "total_cents" INTEGER NOT NULL,
  "sold_at" BIGINT NOT NULL
);
