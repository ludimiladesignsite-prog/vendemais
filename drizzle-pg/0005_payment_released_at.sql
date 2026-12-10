-- 0005: liberação do pagamento (released_at)
ALTER TABLE "payments" ADD COLUMN "released_at" BIGINT;
