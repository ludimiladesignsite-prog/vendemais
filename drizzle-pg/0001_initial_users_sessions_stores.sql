-- 0001: tabelas iniciais — users, sessions, stores
CREATE TABLE "users" (
  "id" SERIAL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "password_hash" TEXT NOT NULL,
  "password_salt" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "store_id" INTEGER,
  "created_at" BIGINT NOT NULL
);

CREATE TABLE "sessions" (
  "id" SERIAL PRIMARY KEY,
  "token_hash" TEXT NOT NULL UNIQUE,
  "user_id" INTEGER NOT NULL,
  "expires_at" BIGINT NOT NULL,
  "created_at" BIGINT NOT NULL
);

CREATE TABLE "stores" (
  "id" SERIAL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "owner_name" TEXT,
  "subscription_status" TEXT NOT NULL DEFAULT 'active',
  "created_at" BIGINT NOT NULL
);
