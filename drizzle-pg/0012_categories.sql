-- 0012: categorias da loja
CREATE TABLE "categories" (
  "id" SERIAL PRIMARY KEY,
  "store_id" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "created_at" BIGINT NOT NULL
);
CREATE INDEX "categories_store_id_idx" ON "categories" ("store_id");
