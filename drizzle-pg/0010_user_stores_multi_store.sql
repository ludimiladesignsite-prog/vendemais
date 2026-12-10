-- 0010: multi-loja por conta (user_stores)
CREATE TABLE "user_stores" (
  "id" SERIAL PRIMARY KEY,
  "user_id" INTEGER NOT NULL,
  "store_id" INTEGER NOT NULL,
  "created_at" BIGINT NOT NULL
);
CREATE INDEX "user_stores_user_id_idx" ON "user_stores" ("user_id");
CREATE INDEX "user_stores_store_id_idx" ON "user_stores" ("store_id");
