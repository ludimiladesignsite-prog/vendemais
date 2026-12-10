# VendeMais no Netlify (plano gratuito, sem cartão)

Adaptação **aditiva** do app standalone para o Netlify. Nada do deploy
Render foi alterado: `render.yaml`, `server/src/standalone.ts` e todo o
núcleo continuam iguais — o Netlify reaproveita o mesmo código.

## Arquivos desta adaptação

| Arquivo | Papel |
|---|---|
| `netlify.toml` | Build (instala Bun + build do client), functions, redirects |
| `server/src/netlify.ts` | Tradução Request ⇄ `handleAction` / `checkDb` (lógica idêntica à do `standalone.ts`) |
| `netlify/functions/actions.ts` | Function `POST /actions` (estilo moderno: default export Request → Response) |
| `netlify/functions/health.ts` | Function `GET /api/health` → `{"ok":true,"db":"up"\|"down"}` |
| `scripts/test-netlify-functions.ts` | Teste local dos handlers sem banco (`bun run test:netlify`) |
| `tsconfig.json` | `include` passou a cobrir `netlify/functions` e `scripts` |
| `package.json` | Novo script `test:netlify` (só isso mudou) |

## 1. O núcleo é compatível com Node — sem mudança

Inventário de APIs específicas do Bun (levantado em `server/src/`):

- **Só `standalone.ts` usa Bun**: `Bun.serve` e `Bun.file`. Esse arquivo
  **não é importado** pelas functions e continua intacto para o Render.
- **Núcleo (`actions.ts`, `auth.ts`, `db.ts`, `storage.ts`, `plans.ts`,
  `schema.ts`)**: só `node:crypto`, `node:fs/promises`, `node:path`,
  `fetch` global, `Buffer` e os pacotes `pg`, `drizzle-orm` e `zod`.
  Tudo roda em Node — **nenhuma adaptação no núcleo foi necessária**.

## 2. Como ficou o `netlify.toml`

```toml
[build]
  publish = "client/dist"
  command = 'export PATH="$HOME/.bun/bin:$PATH"; if ! bun --version >/dev/null 2>&1; then set -o pipefail; curl -fsSL https://bun.sh/install | bash -s "bun-v1.3.10"; export PATH="$HOME/.bun/bin:$PATH"; fi; bun install && bun run build && cd client && bun install && bun run build'

[build.environment]
  NODE_VERSION = "22"
  BUN_VERSION = "1.3.10"

[functions]
  directory = "netlify/functions"
  node_bundler = "esbuild"
  external_node_modules = ["pg"]

[[redirects]]
  from = "/actions"
  to = "/.netlify/functions/actions"
  status = 200

[[redirects]]
  from = "/api/health"
  to = "/.netlify/functions/health"
  status = 200

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```

- **Build**: mesma sequência do `buildCommand` do `render.yaml`,
  precedida da garantia de que o Bun existe. O Netlify **já traz Bun
  pré-instalado** na imagem de build e detecta o `bun.lock` (docs
  "Manage build dependencies"); o instalador via curl é o fallback
  para o caso de não haver Bun, fixado em 1.3.10 (igual ao
  `BUN_VERSION` do `render.yaml`). O `pipefail` existe por um motivo:
  sem ele, `curl | bash` com o curl em erro executa um bash vazio
  (exit 0) e o build seguiria silenciosamente com um Bun errado ou
  ausente — foi exatamente o que aconteceu no teste local, onde o
  download foi bloqueado com HTTP 403 pelo filtro de rede do sandbox.
- **`NODE_VERSION = "22"`**: o runtime das functions segue a versão de
  Node do build (docs "Node.js version for runtime"); 22 é LTS e tem
  `Request`/`Response` globais.
- **`external_node_modules = ["pg"]`**: obrigatório. O `pg` **não pode
  ser empacotado pelo esbuild em ESM** — o bundle gerado quebra ao
  carregar (`Dynamic require of "events" is not supported`, verificado
  no teste local). Externo, o Netlify inclui `node_modules/pg` no zip
  da function e o Node carrega com `require` de verdade. `drizzle-orm`
  e `zod` continuam empacotados normalmente.
- **Redirects**: `/actions` e `/api/health` viram rewrite (status 200)
  para as functions; o SPA fallback `/* → /index.html` vem **por
  último**, senão engole as rotas da API. O frontend não mudou:
  continua chamando `POST /actions` com cookie.

## 3. Como o handler da function funciona

Estilo moderno da Netlify (default export `Request → Response`), sem o
formato Lambda antigo (`event`/`multiValueHeaders`/`isBase64Encoded`):

1. `netlify/functions/actions.ts` só repassa o `Request` para
   `handleActionsRequest()` em `server/src/netlify.ts`.
2. Lá: valida método POST → `req.json()` (JSON inválido → 400
   `invalid_json`) → exige `action` string (→ 400 `invalid_input`).
3. Lê o cookie com `parseCookies(req.headers.get("cookie"))` e valida
   a sessão com `getSessionUser(token)` — igual ao `standalone.ts`.
4. Chama `handleAction(action, args, user, token)` e devolve
   `Response` JSON com o status do resultado e `Set-Cookie` quando
   `login`/`signup`/`logout` retornam cookie.
5. Erros com o **mesmo mapeamento do `standalone.ts`**: `ApiError` →
   seu status/código; mensagem `DB_UNAVAILABLE_MESSAGE` → 503
   `db_unavailable`; resto → 500 `internal_error` (com log).
6. `health.ts` chama `handleHealthRequest()` → `checkDb()` → sempre
   200 com `{"ok":true,"db":"up"|"down"}`, nunca falha sem banco.

Diferenças pequenas vs. o servidor Bun (sem impacto no frontend):
`GET /actions` devolve 404 JSON (no Bun serviria o `index.html`) e
`/api/health` aceita qualquer método (no Bun só GET responde o health).

## 4. Variáveis de ambiente (configurar no painel do Netlify)

| Var | Obrigatória | Obs. |
|---|---|---|
| `DATABASE_URL` | sim | Postgres Neon (use a connection string **com pooler**); sem ela tudo vira 503/`db:"down"` |
| `NODE_ENV` | sim | `production` (liga o flag `Secure` no cookie de sessão) |
| `STORAGE_DRIVER` | sim | `r2` — o driver `local` **não funciona** no Netlify (não há rota `/uploads` nem escrita em disco; o FS da Lambda é efêmero) |
| `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_URL` | sim (com `r2`) | Mesmas do Render; `R2_REGION` opcional (`auto`) |
| `PG_POOL_MAX` | não | Padrão 5. No Netlify, cada instância da function tem seu próprio pool; sob concorrência as conexões somam — considere `1` ou `2` |
| `SESSION_SECRET` | não | Não é lida pelo código (o token de sessão é aleatório + sha256); pode omitir |
| `AWS_LAMBDA_JS_RUNTIME` | não | Só via painel/CLI/API (não aceita `netlify.toml`); só mexa se quiser fixar outro Node |

## 5. Limites do Netlify Free — e se o app cabe neles

Fontes: docs oficiais da Netlify ("Configuration for functions" e
"Pricing"), consultadas em 2026-12-10; taxas de crédito conforme os
docs de créditos da Netlify, verificados por levantamentos de nov/2026.
A conta Netlify da Ludimila foi criada em dez/2026, então vale o plano
por **créditos** (contas criadas a partir de 04/09/2025) — não o plano
legado de 125 mil invocações/mês.

| Limite (Free) | Valor | Impacto no VendeMais |
|---|---|---|
| Execução síncrona | **60 s** (não configurável) | OK. Chamadas normais levam < 2 s; upload de foto + R2 cabe com folga. O número antigo de "10 s" que circula por aí está desatualizado. |
| Memória | **1024 MB** (fixo no Free) | OK. Bundle ~400 KB; `pg` + Drizzle cabem fácil. |
| Payload (buffered, req/resp) | **6 MB** (~4,5 MB efetivos p/ binário em base64) | **Atenção nas fotos — ver §6.** Respostas JSON do app são pequenas. |
| Resposta em streaming | 20 MB | Não usado. |
| Background | 15 min / payload 256 KB | Não usado. |
| Créditos/mês | **300** (teto rígido; sem créditos, todos os sites pausam) | OK p/ loja pequena — ver conta abaixo. |
| Custo de compute | 10 créditos por GB-hora | 300 créditos = 30 GB-hora/mês. A 1024 MB e ~1 s por chamada, ~100 mil chamadas/mês se só houvesse compute. |
| Deploy de produção | 15 créditos cada | Cada deploy come 5% da cota mensal — não deployar à toa. Previews são grátis. |
| Banda / requisições web | 20 créditos/GB; 2 créditos/10 mil reqs | Estáticos saem do CDN; cada `/actions` conta como requisição web. |
| Região das functions | `cmh` (Ohio, EUA), padrão; trocar exige Pro | Bom por acaso: o projeto Neon é `us-east-2` (Ohio) — function e banco ficam no mesmo estado. |
| Build | 1 build por vez; deploy de produção 15 créditos | O build do client leva ~2 s + installs; sem problema. |

**Conclusão**: o app cabe no Free com folga para uso de loja pequena,
desde que as fotos respeitem o limite de payload (§6) e os deploys não
sejam excessivos (15 créditos cada).

## 6. Fotos: o fluxo atual ESTOURA o limite para foto grande

Como funciona hoje (`client/src/api.ts` → `POST /actions`):

- `fileToBase64()` lê o arquivo com `FileReader.readAsDataURL` e tira
  o prefixo `data:...;base64,`; o resto vai como string `imageBase64`
  dentro do JSON de `setStoreLogo`, `createProduct`/`updateProduct` e
  `uploadImage`. **Não é multipart — é base64 dentro do JSON.**
- No servidor, `uploadToStore()` decodifica e rejeita acima de
  **10 MB** (`actions.ts`); depois faz PUT no R2.

A conta, no Netlify:

- Base64 infla ~33%: uma foto de 4,5 MB vira ~6 MB de JSON e bate no
  teto de 6 MB da function — a requisição é rejeitada na borda (413),
  antes de chegar ao handler. **Foto decodificada acima de ~4,5 MB não
  passa no Netlify**, embora passe no Render (limite do app: 10 MB).
- Foto de celular típica tem 2–6 MB: fotos de ~2–4 MB passam; acima
  de ~4,5 MB falham. Não é um caso raro — é o uso normal da lojista.
- Timeout não é o problema (60 s bastam para o PUT no R2); o
  gargalo é o **payload**.

**Mitigação mínima (não implementada — só reportada, como pedido)**:

1. **Comprimir/redimensionar no cliente antes do base64** (ex.:
   canvas, máx. 1600 px no lado maior, JPEG ~0,8): foto típica cai
   para < 1 MB e o fluxo atual passa a caber sempre. É a mudança
   menor e resolve o caso real.
2. **Upload direto ao R2 com URL pré-assinada** (function só assina;
   o navegador faz PUT no R2): elimina o payload da function, mas é
   mudança maior (novo endpoint + CORS no bucket + ajuste no client).
3. **Alinhar o limite do servidor**: baixar o teto de 10 MB para ~4 MB
   em `uploadToStore()` daria erro legível no app em vez de 413 na
   borda — mas sozinho não resolve, só troca o erro.

Recomendação: fazer (1) antes de divulgar o link do Netlify; (2) fica
para quando o volume de fotos justificar.

## 7. Teste local (sem deploy, sem banco)

```bash
bun run test:netlify   # 8 checagens; deve dar "8 passed, 0 failed"
```

Cobre health sem banco, `getPlans`, login sem banco (503),
ação desconhecida, JSON inválido, falta de `action`, GET em
`/actions` e `Content-Type`. O script apaga `DATABASE_URL` antes de
importar os handlers (o Bun carrega o `.env` sozinho).

Checagem extra feita nesta adaptação: bundle com o esbuild (o mesmo
empacotador do Netlify) e execução em **Node puro** (v24) — foi assim
que apareceu o problema do `pg` em ESM (§2).

**Teste com banco (pendente — após as migrations)**: com `DATABASE_URL`
válido no `.env`, `bun run test:netlify` deve dar `db:"up"` no health;
depois conferir `login`/`signup` (resposta com `Set-Cookie`) e um
upload pequeno (`uploadImage` com foto < 1 MB) contra o Neon.

## 8. Publicar no Netlify

1. No painel do Netlify: "Add new site" → "Import an existing
   project" → GitHub `ludimiladesignsite-prog/vendemais` (branch
   `main`). O `netlify.toml` já define build, publish e functions.
2. Em "Site settings → Environment variables", cadastrar as vars do
   §4 (valores iguais aos do Render, exceto `PORT`).
3. Deploy. Conferir: site abre; `GET /api/health` devolve
   `{"ok":true,"db":"up"}`; login funciona; upload de foto pequena
   funciona.
4. **Migrations antes do primeiro uso**: o banco Neon precisa das
   13 migrations (`bun run db:migrate`) — outro agente está fazendo
   isso em paralelo; sem elas, tudo responde 503/`db:"down"`.

## 9. Pendências e riscos

- **Migrations do Neon pendentes** (outro agente) — sem elas o app no
  Netlify sobe mas nenhuma ação funciona (503).
- **Teste com banco pendente** (§7) — handler testado só sem banco;
  falta validar sessão/cookie e upload contra o Neon.
- **Fotos > ~4,5 MB falham** (§6) — mitigação (compressão no client)
  não implementada.
- **Cold start**: primeira chamada após inatividade acorda a Lambda
  (~1 s) + o Neon Free suspenso (alguns segundos) — a primeira
  requisição do dia pode levar vários segundos, dentro dos 60 s.
  Chamadas seguintes reaproveitam a instância quente e o pool.
- **Conexões Postgres**: cada instância quente segura um pool de até
  `PG_POOL_MAX`; picos de concorrência multiplicam conexões no Neon
  Free — manter `PG_POOL_MAX` baixo (§4).
- **Créditos**: 300/mês cobrem tudo (deploys + compute + banda +
  requisições). Se acabarem, **todos** os sites da conta pausam até o
  mês seguinte (sem auto-recarga no Free). Acompanhar em
  "Usage" no painel.
- **Download do Bun não testado aqui**: o sandbox onde este trabalho
  foi feito bloqueia o download do instalador oficial (HTTP 403 do
  filtro de rede); a sequência de build foi testada do zero com o Bun
  já instalado (ver §10). No build do Netlify o download deve
  funcionar — e se o Bun já existir na imagem, o instalador nem roda.
- **Driver `local` sem rota**: `GET /uploads/...` cai no SPA fallback
  no Netlify (devolve `index.html`). Só importa se alguém ligar
  `STORAGE_DRIVER=local` — não fazer em produção.
- As functions também respondem direto em
  `/.netlify/functions/actions` e `/.netlify/functions/health`
  (o redirect não as esconde) — sem problema, é o comportamento
  padrão do Netlify.

## 10. Como foi validado aqui (2026-12-10)

- `tsc --noEmit` na raiz: **ok** (exit 0, inclui `netlify/functions`
  e `scripts`); `tsc` do client: **ok**.
- **Build do zero** com o comando extraído do `netlify.toml`
  (`rm -rf client/dist client/node_modules node_modules` + sequência
  completa): **ok** — `client/dist` regenerado com `index.html` real
  (React, 423 bytes) + `assets/index-eGdRCmyE.js` (214 KB) +
  `assets/index-B1KCUZul.css` (11 KB); nenhum placeholder. Rodado
  duas vezes (antes e depois do ajuste do comando), hashes idênticos.
- **Bundle esbuild + Node puro**: `actions` (392 KB) e `health`
  (342 KB) empacotados com `--external:pg` e executados no Node 24 —
  **8/8 checagens passaram** (mesmas do `bun run test:netlify`).
- **Não testado aqui**: download do instalador do Bun (bloqueado
  pelo sandbox, §9), deploy real no Netlify, handler contra o Neon
  (aguarda migrations) e `netlify dev` (CLI não instalada).
- **Não alterado**: `render.yaml`, `server/src/standalone.ts` e
  nenhum outro arquivo do núcleo — só os arquivos listados no topo.
