-- 0004: duração do plano e fim da assinatura na loja
ALTER TABLE "stores" ADD COLUMN "plan_days" INTEGER;
ALTER TABLE "stores" ADD COLUMN "subscription_ends_at" BIGINT;
