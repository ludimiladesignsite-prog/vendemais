# VendeMais — Backend Standalone

App de gestão para lojistas, por assinatura. Backend standalone em
**Bun + TypeScript + Drizzle ORM + Postgres**, feito para publicar no
**Render Free + Neon Free**.

O frontend React vive em `client/` (buildado por outro fluxo) e é servido
pelo próprio servidor a partir de `client/dist`. Este repositório contém
**só o backend** — não há dependência do SDK da plataforma Muse.

## Arquitetura

```
server/src/
  standalone.ts   Bun.serve: estáticos de client/dist + POST /actions + GET /api/health
  actions.ts      dispatch de todas as ações do contrato de API
  schema.ts       tabelas Drizzle (Postgres)
  db.ts           pool pg + cliente Drizzle (lazy; sem DATABASE_URL o servidor sobe mesmo assim)
  auth.ts         scrypt + salt, sessões sha256 (30 dias, cookie httpOnly)
  storage.ts      fotos: driver 'r2' (Cloudflare R2, S3-compatível) ou 'local' (./uploads)
  plans.ts        planos e preços
  migrate.ts      aplica drizzle-pg/*.sql em ordem
  build-client.ts valida client/dist; cria placeholder se o frontend ainda não foi buildado
drizzle-pg/       13 migrations SQL (0001..0013)
```

## Contrato de API

O cliente chama `POST /actions` com JSON `{"action": "<nome>", ...args}` e
recebe JSON de volta. A sessão vai num cookie httpOnly (`vendemais_session`).

| Grupo | Ações |
|---|---|
| auth | `signup({name,email,password})`, `login({email,password})`, `logout()`, `getMe()`, `changePassword({currentPassword, newPassword})` |
| stores | `listMyStores()`, `createStore({name, ownerName, clientEmail?})`, `updateStore({storeId, ...fields})`, `setStoreLogo({storeId, imageBase64, ext})`, `setThemeColor({storeId, color})`, `setStoreContacts({storeId, instagram, whatsapp, pixKey, cardLink})`, `setAnnouncement({storeId, announcement})`, `startTrial({storeId})`, `getStorefront({storeId})` (pública) |
| products | `listProducts({storeId, category?})`, `createProduct({storeId, name, priceCents, costCents?, stock, lowStockThreshold?, category?, color?, size?, sku?, description?, imageBase64?, imageExt?})`, `updateProduct({id, ...fields})`, `deleteProduct({id})`, `uploadImage({storeId, kind: 'product'\|'logo'\|'banner', imageBase64, ext})` |
| sales | `listSales({storeId})`, `createSale({storeId, productId, quantity})` |
| categories | `listCategories({storeId})`, `createCategory({storeId, name})`, `renameCategory({id, name})`, `deleteCategory({id})` |
| payments/plans | `getPlans()`, `createPayment({storeId, planId, method})`, `listPayments({storeId})`, `getPaymentInfo()` (qualquer usuário logado; só `accountName`, `pixKey`, `paymentLink` da ADM) |
| admin (só role `admin`) | `adminListStores()`, `adminListPending()`, `adminActivate({storeId, days})`, `adminSetPlanDays({storeId, days})`, `getAdminFintech()`, `saveAdminFintech({accountName, accountEmail, pixKey, paymentLink, accountId})`, `adminReleasePayment({paymentId})` |
| invoices | `listInvoices({storeId})`, `createInvoice({storeId, saleId?, customerName?, customerDocument?, amountCents?, items?})`, `cancelInvoice({id})`, `getFiscalConfig({storeId})`, `saveFiscalConfig({storeId, ...fields})` |
| paymentLinks | `listPaymentLinks({storeId})`, `createPaymentLink({storeId, title, amountCents, method})`, `deletePaymentLink({id})` |

Erros voltam como `{ "error": "<codigo>", "message": "<texto>" }` com o
status HTTP correspondente (400 validação, 401 sem login, 403 sem permissão
ou loja bloqueada, 404 não encontrado, 503 banco indisponível).

Campos que o frontend espera (nomes exatos): nas lojas, `trialEndsAt`,
`planDaysLeft` (dias restantes do plano), `status` (alias de
`subscriptionStatus`), `ownerEmail`/`email` (e-mail da lojista cliente);
nos pagamentos, `status` e `releasedWithoutCharge` (`true` quando liberado —
a liberação é manual e sem cobrança); em `signup`/`login`/`getMe`,
`userEmail` (e-mail do usuário logado).

`GET /api/health` retorna `{ "ok": true, "db": "up" | "down" }`.

## Regras de negócio

- **Admin automática:** o e-mail `ludimilatexto@gmail.com` vira `role: admin`
  no cadastro. Login só com e-mail + senha (sem Google).
- **Até 3 lojas por conta** (`user_stores`).
- **Trial de 10 minutos por loja, uma única vez** (`trial_used`):
  `startTrial` inicia o countdown (`trialEndsAt`). Depois de expirar sem
  assinatura ativa, o servidor **bloqueia** criação de venda e demais
  mutações da loja (`error: "store_locked"`). Pagamento (`createPayment`) e
  leituras continuam liberados.
- **Planos:** 1 loja R$ 39,90/mês (trimestral R$ 107,70 total, anual
  R$ 382,80 total); até 3 lojas R$ 69,90/mês (trimestral R$ 188,70 total,
  anual R$ 670,80 total). Assinatura = `plan_days` + `subscription_ends_at`.
- **Checkout NÃO cobra de verdade:** `createPayment` só grava `payments`
  com status `aguardando_provedor`. A liberação é manual pela ADM
  (`adminReleasePayment` define `released_at` e estende a assinatura pelos
  dias do plano). Dados da InfinityPay ficam em `admin_settings`; **nunca**
  coloque credenciais no código.
- **Senhas:** scrypt (`node:crypto`) + salt. **Sessões:** token sha256,
  expiração de 30 dias.
- **SKU** opcional, máx. 60 caracteres.
- **Fotos:** o banco guarda só a chave (`products|logos|banners/{storeId}/{timestamp}-{aleatório}.{ext}`).
  O driver `local` salva em `./uploads` e serve em `/uploads/...`; o driver
  `r2` faz upload S3-compatível (SigV4) e devolve a URL pública.

## Desenvolvimento local

```bash
cp .env.example .env   # preencha DATABASE_URL (e R2, se for usar)
bun install
bun run db:migrate     # cria as tabelas no Postgres
bun run start          # http://localhost:3000
```

Sem Postgres local, o servidor ainda sobe: `/api/health` responde
`{"ok": true, "db": "down"}` e as ações retornam 503 com a mensagem
`Banco de dados indisponível: defina DATABASE_URL...`.

Scripts:

| Script | O quê |
|---|---|
| `bun run build` | valida `client/dist`; cria `client/dist/index.html` placeholder se o frontend ainda não foi buildado (nunca sobrescreve um build real) |
| `bun run start` | sobe o servidor (`server/src/standalone.ts`) |
| `bun run db:migrate` | aplica `drizzle-pg/*.sql` em ordem, registrando em `__drizzle_migrations` |
| `bun run typecheck` | `tsc --noEmit` |

## Deploy (Render Free + Neon Free)

1. **Neon:** crie o projeto/banco grátis e copie a `DATABASE_URL`
   (com `?sslmode=require`).
2. **Cloudflare R2 (grátis):** crie o bucket, um token de API com acesso ao
   bucket e ative o domínio público (ou `r2.dev`) para `R2_PUBLIC_URL`.
3. **GitHub:** suba este diretório (`vendemais-standalone/`) num repositório.
4. **Render:** crie o Web Service a partir do repositório (o `render.yaml`
   já define build/start). Preencha as variáveis marcadas `sync: false` no
   painel do Render: `DATABASE_URL`, `SESSION_SECRET` (string longa e
   aleatória) e as `R2_*`.
5. **Banco:** rode as migrations uma vez contra o Neon:
   `DATABASE_URL=<url-do-neon> bun run db:migrate` (ou via shell do Render).
   O banco publicado começa vazio — esperado.
6. **Frontend:** o build do Render já compila o client (`cd client && bun install && bun run build`) e gera `client/dist` automaticamente; o placeholder do servidor só aparece se esse passo falhar.

Notas do plano grátis: o Render dorme após ~15 min sem uso (cerca de 1 min
para acordar) e não há backup automático do banco — exporte o Neon
periodicamente se precisar.

## Variáveis de ambiente

Ver `.env.example` (todas documentadas, sem valores reais).

## Deploy no Netlify (sem cartão) — alternativo ao Render

Ver [`NETLIFY.md`](NETLIFY.md): `netlify.toml` (build + functions +
redirects), functions em `netlify/functions/` (`POST /actions` e
`GET /api/health`) e teste local com `bun run test:netlify`. O deploy
Render (`render.yaml` + `standalone.ts`) continua intacto — a
adaptação Netlify é aditiva e reaproveita o mesmo núcleo.
