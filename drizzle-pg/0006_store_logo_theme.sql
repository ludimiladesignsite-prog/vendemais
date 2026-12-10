-- 0006: logo e cor do tema da loja
ALTER TABLE "stores" ADD COLUMN "logo_blob_key" TEXT;
ALTER TABLE "stores" ADD COLUMN "theme_color" TEXT;
