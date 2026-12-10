import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  ADMIN_EMAIL,
  clearSessionCookie,
  createSession,
  destroySession,
  hashPassword,
  publicUser,
  sessionCookie,
  verifyPassword,
  type SessionUser,
} from "./auth";
import { requireDb, type DB } from "./db";
import { getPlan, planToJson, PLANS } from "./plans";
import * as schema from "./schema";
import {
  decodeBase64Image,
  getStorage,
  normalizeExt,
  type UploadKind,
} from "./storage";

const {
  adminSettings,
  categories,
  fiscalConfigs,
  invoices,
  paymentLinks,
  payments,
  products,
  sales,
  sessions,
  stores,
  userStores,
  users,
} = schema;

export const TRIAL_MS = 10 * 60 * 1000; // trial de 10 minutos por loja
export const MAX_STORES_PER_ACCOUNT = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

// ------------------------------------------------------------------ erros --
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const badRequest = (code: string, message: string) => new ApiError(400, code, message);
const unauthorized = (message = "Não autenticado.") => new ApiError(401, "unauthorized", message);
const forbidden = (message = "Sem permissão.") => new ApiError(403, "forbidden", message);
const notFound = (what = "Registro não encontrado.") => new ApiError(404, "not_found", what);

// -------------------------------------------------------------- validação --
function parse<T>(s: z.ZodType<T>, args: unknown): T {
  const r = s.safeParse(args);
  if (!r.success) {
    throw badRequest("invalid_input", r.error.issues.map((i) => i.message).join("; "));
  }
  return r.data;
}

const idSchema = z.number().int().positive();
const storeIdSchema = z.object({ storeId: idSchema });
const emailSchema = z.string().trim().toLowerCase().email("E-mail inválido.");
const nonEmpty = (label: string) => z.string().trim().min(1, `${label} é obrigatório.`);

// ------------------------------------------------------------ serialização -
type StoreRow = typeof stores.$inferSelect;
type ProductRow = typeof products.$inferSelect;

function storeJson(s: StoreRow) {
  const storage = getStorage();
  return {
    id: s.id,
    name: s.name,
    ownerName: s.ownerName,
    // E-mail da lojista cliente (usado pela ADM para ativação por e-mail).
    ownerEmail: s.clientEmail,
    email: s.clientEmail,
    subscriptionStatus: s.subscriptionStatus,
    // Alias esperado pelo frontend.
    status: s.subscriptionStatus,
    createdAt: s.createdAt,
    planId: s.planId,
    planDays: s.planDays,
    // Dias restantes do plano (0 sem assinatura ou expirada).
    planDaysLeft: planDaysLeft(s),
    subscriptionEndsAt: s.subscriptionEndsAt,
    logoBlobKey: s.logoBlobKey,
    logoUrl: storage.getUrl(s.logoBlobKey),
    themeColor: s.themeColor,
    instagram: s.instagram,
    whatsapp: s.whatsapp,
    pixKey: s.pixKey,
    cardLink: s.cardLink,
    bannerBlobKey: s.bannerBlobKey,
    bannerUrl: storage.getUrl(s.bannerBlobKey),
    announcement: s.announcement,
    clientEmail: s.clientEmail,
    trialEndsAt: s.trialEndsAt,
    trialUsed: s.trialUsed,
    subscriptionActive: isSubscriptionActive(s),
    trialActive: isTrialActive(s),
  };
}

type PaymentRow = typeof payments.$inferSelect;

/** Liberação é sempre manual e sem cobrança: flag esperada pelo frontend. */
function paymentJson(p: PaymentRow) {
  return { ...p, releasedWithoutCharge: p.status === "liberado" };
}

function productJson(p: ProductRow) {
  return {
    id: p.id,
    storeId: p.storeId,
    name: p.name,
    priceCents: p.priceCents,
    stock: p.stock,
    lowStockThreshold: p.lowStockThreshold,
    imageBlobKey: p.imageBlobKey,
    imageUrl: getStorage().getUrl(p.imageBlobKey),
    createdAt: p.createdAt,
    featured: p.featured,
    sortOrder: p.sortOrder,
    category: p.category,
    color: p.color,
    size: p.size,
    sku: p.sku,
    description: p.description,
    costCents: p.costCents,
  };
}

// -------------------------------------------------------- regras de acesso -
function isSubscriptionActive(s: StoreRow): boolean {
  return (
    s.subscriptionStatus === "active" &&
    s.subscriptionEndsAt != null &&
    s.subscriptionEndsAt > Date.now()
  );
}

/** Dias inteiros restantes até subscriptionEndsAt (0 quando não há/expirou). */
function planDaysLeft(s: StoreRow): number {
  if (!s.subscriptionEndsAt) return 0;
  const ms = s.subscriptionEndsAt - Date.now();
  return ms <= 0 ? 0 : Math.ceil(ms / DAY_MS);
}

function isTrialActive(s: StoreRow): boolean {
  return s.trialEndsAt != null && s.trialEndsAt > Date.now();
}

/** A loja pode sofrer mutações? Assinatura ativa OU trial em andamento. */
function assertStoreWritable(s: StoreRow): void {
  if (isSubscriptionActive(s) || isTrialActive(s)) return;
  throw new ApiError(
    403,
    "store_locked",
    "O período de teste (10 minutos) acabou e não há assinatura ativa. Assine um plano para continuar usando a loja.",
  );
}

function requireAuth(user: SessionUser | null): SessionUser {
  if (!user) throw unauthorized();
  return user;
}

function requireAdmin(user: SessionUser | null): SessionUser {
  const u = requireAuth(user);
  if (u.role !== "admin") throw forbidden("Apenas a administradora pode fazer isso.");
  return u;
}

/** Carrega a loja e garante que o usuário é dono dela (ou admin). */
async function loadOwnedStore(db: DB, storeId: number, user: SessionUser): Promise<StoreRow> {
  const rows = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
  const store = rows[0];
  if (!store) throw notFound("Loja não encontrada.");
  if (user.role === "admin") return store;
  const link = await db
    .select()
    .from(userStores)
    .where(and(eq(userStores.userId, user.id), eq(userStores.storeId, storeId)))
    .limit(1);
  if (!link[0]) throw forbidden("Esta loja não pertence à sua conta.");
  return store;
}

async function countUserStores(db: DB, userId: number): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)` })
    .from(userStores)
    .where(eq(userStores.userId, userId));
  return Number(rows[0]?.n ?? 0);
}

// ------------------------------------------------------------------- auth --
async function signup(args: unknown) {
  const { name, email, password } = parse(
    z.object({
      name: nonEmpty("Nome"),
      email: emailSchema,
      password: z.string().min(6, "A senha precisa de ao menos 6 caracteres."),
    }),
    args,
  );
  const db = requireDb();
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing[0]) throw new ApiError(409, "email_in_use", "Já existe uma conta com este e-mail.");
  // E-mail da Ludimila é reconhecido automaticamente como administradora.
  const role = email === ADMIN_EMAIL ? "admin" : "client";
  const { hash, salt } = hashPassword(password);
  const inserted = await db
    .insert(users)
    .values({ name, email, passwordHash: hash, passwordSalt: salt, role, createdAt: Date.now() })
    .returning();
  const user = inserted[0];
  const token = await createSession(user.id);
  return {
    status: 200,
    body: { user: publicUser(user), userEmail: user.email },
    setCookie: sessionCookie(token),
  };
}

async function login(args: unknown) {
  const { email, password } = parse(
    z.object({ email: emailSchema, password: z.string().min(1, "Informe a senha.") }),
    args,
  );
  const db = requireDb();
  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const user = rows[0];
  if (!user || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
    throw new ApiError(401, "invalid_credentials", "E-mail ou senha inválidos.");
  }
  const token = await createSession(user.id);
  return {
    status: 200,
    body: { user: publicUser(user), userEmail: user.email },
    setCookie: sessionCookie(token),
  };
}

async function logout(_args: unknown, user: SessionUser | null, token: string | null) {
  if (token) await destroySession(token);
  void user;
  return { status: 200, body: { ok: true }, setCookie: clearSessionCookie() };
}

async function getMe(_args: unknown, user: SessionUser | null) {
  const u = publicUser(requireAuth(user));
  return { status: 200, body: { user: u, userEmail: u.email } };
}

async function changePassword(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { currentPassword, newPassword } = parse(
    z.object({
      currentPassword: z.string().min(1, "Informe a senha atual."),
      newPassword: z.string().min(6, "A nova senha precisa de ao menos 6 caracteres."),
    }),
    args,
  );
  const db = requireDb();
  const rows = await db.select().from(users).where(eq(users.id, u.id)).limit(1);
  const current = rows[0];
  if (!current) throw unauthorized();
  if (!verifyPassword(currentPassword, current.passwordHash, current.passwordSalt)) {
    throw new ApiError(401, "invalid_current_password", "A senha atual está incorreta.");
  }
  const { hash, salt } = hashPassword(newPassword);
  await db
    .update(users)
    .set({ passwordHash: hash, passwordSalt: salt })
    .where(eq(users.id, u.id));
  return { status: 200, body: { ok: true } };
}

// ------------------------------------------------------------------ lojas --
async function listMyStores(_args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const db = requireDb();
  const links = await db
    .select()
    .from(userStores)
    .where(eq(userStores.userId, u.id))
    .orderBy(desc(userStores.createdAt));
  const out: ReturnType<typeof storeJson>[] = [];
  for (const l of links) {
    const rows = await db.select().from(stores).where(eq(stores.id, l.storeId)).limit(1);
    if (rows[0]) out.push(storeJson(rows[0]));
  }
  return { status: 200, body: { stores: out } };
}

async function createStore(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { name, ownerName, clientEmail } = parse(
    z.object({
      name: nonEmpty("Nome da loja"),
      ownerName: z.string().trim().optional(),
      // E-mail da lojista cliente (usado pela ADM para ativação por e-mail);
      // sem ele, usa o e-mail da conta que criou a loja.
      clientEmail: emailSchema.optional(),
    }),
    args,
  );
  const db = requireDb();
  if ((await countUserStores(db, u.id)) >= MAX_STORES_PER_ACCOUNT) {
    throw new ApiError(400, "store_limit", "Cada conta pode ter no máximo 3 lojas.");
  }
  const inserted = await db
    .insert(stores)
    .values({
      name,
      ownerName: ownerName || u.name,
      subscriptionStatus: "active",
      createdAt: Date.now(),
      clientEmail: clientEmail ?? u.email,
    })
    .returning();
  const store = inserted[0];
  await db.insert(userStores).values({ userId: u.id, storeId: store.id, createdAt: Date.now() });
  return { status: 201, body: { store: storeJson(store) } };
}

async function updateStore(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const data = parse(
    z.object({
      storeId: idSchema,
      name: z.string().trim().min(1).optional(),
      ownerName: z.string().trim().optional(),
      themeColor: z.string().trim().optional(),
      instagram: z.string().trim().optional(),
      whatsapp: z.string().trim().optional(),
      pixKey: z.string().trim().optional(),
      cardLink: z.string().trim().optional(),
      announcement: z.string().optional(),
    }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, data.storeId, u);
  const patch: Partial<StoreRow> = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.ownerName !== undefined) patch.ownerName = data.ownerName;
  if (data.themeColor !== undefined) patch.themeColor = data.themeColor;
  if (data.instagram !== undefined) patch.instagram = data.instagram;
  if (data.whatsapp !== undefined) patch.whatsapp = data.whatsapp;
  if (data.pixKey !== undefined) patch.pixKey = data.pixKey;
  if (data.cardLink !== undefined) patch.cardLink = data.cardLink;
  if (data.announcement !== undefined) patch.announcement = data.announcement;
  if (Object.keys(patch).length === 0) return { status: 200, body: { store: storeJson(store) } };
  const updated = await db
    .update(stores)
    .set(patch)
    .where(eq(stores.id, store.id))
    .returning();
  return { status: 200, body: { store: storeJson(updated[0]) } };
}

async function uploadToStore(
  db: DB,
  store: StoreRow,
  kind: UploadKind,
  imageBase64: string,
  ext: string,
): Promise<string> {
  const bytes = decodeBase64Image(imageBase64);
  if (bytes.length === 0) throw badRequest("invalid_input", "Imagem vazia ou inválida.");
  if (bytes.length > 10 * 1024 * 1024) throw badRequest("invalid_input", "Imagem maior que 10 MB.");
  const storage = getStorage();
  return storage.put(kind, store.id, normalizeExt(ext), bytes);
}

async function setStoreLogo(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId, imageBase64, ext } = parse(
    z.object({ storeId: idSchema, imageBase64: nonEmpty("Imagem"), ext: z.string().optional() }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, storeId, u);
  assertStoreWritable(store);
  const key = await uploadToStore(db, store, "logo", imageBase64, ext ?? "png");
  const updated = await db
    .update(stores)
    .set({ logoBlobKey: key })
    .where(eq(stores.id, store.id))
    .returning();
  return { status: 200, body: { store: storeJson(updated[0]), logoUrl: getStorage().getUrl(key) } };
}

async function setThemeColor(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId, color } = parse(
    z.object({ storeId: idSchema, color: z.string().trim().min(1, "Informe a cor.") }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, storeId, u);
  assertStoreWritable(store);
  const updated = await db
    .update(stores)
    .set({ themeColor: color })
    .where(eq(stores.id, store.id))
    .returning();
  return { status: 200, body: { store: storeJson(updated[0]) } };
}

async function setStoreContacts(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const data = parse(
    z.object({
      storeId: idSchema,
      instagram: z.string().trim().optional(),
      whatsapp: z.string().trim().optional(),
      pixKey: z.string().trim().optional(),
      cardLink: z.string().trim().optional(),
    }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, data.storeId, u);
  assertStoreWritable(store);
  const patch: Partial<StoreRow> = {};
  if (data.instagram !== undefined) patch.instagram = data.instagram;
  if (data.whatsapp !== undefined) patch.whatsapp = data.whatsapp;
  if (data.pixKey !== undefined) patch.pixKey = data.pixKey;
  if (data.cardLink !== undefined) patch.cardLink = data.cardLink;
  const updated = await db
    .update(stores)
    .set(patch)
    .where(eq(stores.id, store.id))
    .returning();
  return { status: 200, body: { store: storeJson(updated[0]) } };
}

async function setAnnouncement(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId, announcement } = parse(
    z.object({ storeId: idSchema, announcement: z.string() }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, storeId, u);
  assertStoreWritable(store);
  const updated = await db
    .update(stores)
    .set({ announcement })
    .where(eq(stores.id, store.id))
    .returning();
  return { status: 200, body: { store: storeJson(updated[0]) } };
}

async function startTrial(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId } = parse(storeIdSchema, args);
  const db = requireDb();
  const store = await loadOwnedStore(db, storeId, u);
  if (store.trialUsed) {
    throw new ApiError(400, "trial_used", "O teste grátis de 10 minutos já foi usado nesta loja.");
  }
  const trialEndsAt = Date.now() + TRIAL_MS;
  const updated = await db
    .update(stores)
    .set({ trialUsed: 1, trialEndsAt })
    .where(eq(stores.id, store.id))
    .returning();
  return { status: 200, body: { store: storeJson(updated[0]), trialEndsAt } };
}

async function getStorefront(args: unknown) {
  const { storeId } = parse(storeIdSchema, args);
  const db = requireDb();
  const rows = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
  const store = rows[0];
  if (!store) throw notFound("Loja não encontrada.");
  const prods = await db
    .select()
    .from(products)
    .where(eq(products.storeId, store.id))
    .orderBy(desc(products.featured), products.sortOrder, desc(products.createdAt));
  return {
    status: 200,
    body: { store: storeJson(store), products: prods.map(productJson) },
  };
}

// --------------------------------------------------------------- produtos --
async function listProducts(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId, category } = parse(
    z.object({ storeId: idSchema, category: z.string().trim().optional() }),
    args,
  );
  const db = requireDb();
  await loadOwnedStore(db, storeId, u);
  const where = category
    ? and(eq(products.storeId, storeId), eq(products.category, category))
    : eq(products.storeId, storeId);
  const rows = await db
    .select()
    .from(products)
    .where(where)
    .orderBy(desc(products.featured), products.sortOrder, desc(products.createdAt));
  return { status: 200, body: { products: rows.map(productJson) } };
}

const productFields = {
  name: z.string().trim().min(1, "Nome do produto é obrigatório."),
  priceCents: z.number().int().min(0, "Preço inválido."),
  costCents: z.number().int().min(0).optional(),
  stock: z.number().int().min(0),
  lowStockThreshold: z.number().int().min(0).optional(),
  category: z.string().trim().optional(),
  color: z.string().trim().optional(),
  size: z.string().trim().optional(),
  sku: z.string().trim().max(60, "SKU com no máximo 60 caracteres.").optional(),
  description: z.string().optional(),
  featured: z.number().int().min(0).max(1).optional(),
  sortOrder: z.number().int().optional(),
};

async function createProduct(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const data = parse(
    z.object({
      storeId: idSchema,
      ...productFields,
      imageBase64: z.string().optional(),
      imageExt: z.string().optional(),
    }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, data.storeId, u);
  assertStoreWritable(store);
  let imageBlobKey: string | null = null;
  if (data.imageBase64) {
    imageBlobKey = await uploadToStore(db, store, "product", data.imageBase64, data.imageExt ?? "jpg");
  }
  const inserted = await db
    .insert(products)
    .values({
      storeId: store.id,
      name: data.name,
      priceCents: data.priceCents,
      costCents: data.costCents ?? null,
      stock: data.stock,
      lowStockThreshold: data.lowStockThreshold ?? 3,
      category: data.category ?? null,
      color: data.color ?? null,
      size: data.size ?? null,
      sku: data.sku ?? null,
      description: data.description ?? null,
      imageBlobKey,
      featured: data.featured ?? 0,
      sortOrder: data.sortOrder ?? 0,
      createdAt: Date.now(),
    })
    .returning();
  return { status: 201, body: { product: productJson(inserted[0]) } };
}

async function updateProduct(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const data = parse(
    z.object({
      id: idSchema,
      name: productFields.name.optional(),
      priceCents: productFields.priceCents.optional(),
      costCents: productFields.costCents,
      stock: productFields.stock.optional(),
      lowStockThreshold: productFields.lowStockThreshold,
      category: productFields.category,
      color: productFields.color,
      size: productFields.size,
      sku: productFields.sku,
      description: productFields.description,
      featured: productFields.featured,
      sortOrder: productFields.sortOrder,
      imageBase64: z.string().optional(),
      imageExt: z.string().optional(),
    }),
    args,
  );
  const db = requireDb();
  const rows = await db.select().from(products).where(eq(products.id, data.id)).limit(1);
  const product = rows[0];
  if (!product) throw notFound("Produto não encontrado.");
  const store = await loadOwnedStore(db, product.storeId, u);
  assertStoreWritable(store);
  const patch: Partial<ProductRow> = {};
  for (const k of [
    "name",
    "priceCents",
    "costCents",
    "stock",
    "lowStockThreshold",
    "category",
    "color",
    "size",
    "sku",
    "description",
    "featured",
    "sortOrder",
  ] as const) {
    if (data[k] !== undefined) (patch as Record<string, unknown>)[k] = data[k];
  }
  if (data.imageBase64) {
    patch.imageBlobKey = await uploadToStore(db, store, "product", data.imageBase64, data.imageExt ?? "jpg");
  }
  if (Object.keys(patch).length === 0) return { status: 200, body: { product: productJson(product) } };
  const updated = await db
    .update(products)
    .set(patch)
    .where(eq(products.id, product.id))
    .returning();
  return { status: 200, body: { product: productJson(updated[0]) } };
}

async function deleteProduct(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { id } = parse(z.object({ id: idSchema }), args);
  const db = requireDb();
  const rows = await db.select().from(products).where(eq(products.id, id)).limit(1);
  const product = rows[0];
  if (!product) throw notFound("Produto não encontrado.");
  const store = await loadOwnedStore(db, product.storeId, u);
  assertStoreWritable(store);
  await db.delete(products).where(eq(products.id, id));
  return { status: 200, body: { ok: true } };
}

async function uploadImage(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId, kind, imageBase64, ext } = parse(
    z.object({
      storeId: idSchema,
      kind: z.enum(["product", "logo", "banner"]),
      imageBase64: nonEmpty("Imagem"),
      ext: z.string().optional(),
    }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, storeId, u);
  assertStoreWritable(store);
  const key = await uploadToStore(db, store, kind as UploadKind, imageBase64, ext ?? "jpg");
  return { status: 200, body: { key, url: getStorage().getUrl(key) } };
}

// ----------------------------------------------------------------- vendas --
async function listSales(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId } = parse(storeIdSchema, args);
  const db = requireDb();
  await loadOwnedStore(db, storeId, u);
  const rows = await db
    .select()
    .from(sales)
    .where(eq(sales.storeId, storeId))
    .orderBy(desc(sales.soldAt));
  return { status: 200, body: { sales: rows } };
}

async function createSale(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId, productId, quantity } = parse(
    z.object({ storeId: idSchema, productId: idSchema, quantity: z.number().int().min(1) }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, storeId, u);
  assertStoreWritable(store);
  const prows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  const product = prows[0];
  if (!product || product.storeId !== storeId) throw notFound("Produto não encontrado.");
  if (product.stock < quantity) {
    throw new ApiError(400, "insufficient_stock", `Estoque insuficiente: há ${product.stock} unidade(s).`);
  }
  const totalCents = product.priceCents * quantity;
  const inserted = await db
    .insert(sales)
    .values({
      storeId,
      productId,
      productName: product.name,
      quantity,
      unitPriceCents: product.priceCents,
      totalCents,
      soldAt: Date.now(),
    })
    .returning();
  await db
    .update(products)
    .set({ stock: product.stock - quantity })
    .where(eq(products.id, product.id));
  return { status: 201, body: { sale: inserted[0] } };
}

// ------------------------------------------------------------- categorias --
async function listCategories(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId } = parse(storeIdSchema, args);
  const db = requireDb();
  await loadOwnedStore(db, storeId, u);
  const rows = await db
    .select()
    .from(categories)
    .where(eq(categories.storeId, storeId))
    .orderBy(categories.name);
  return { status: 200, body: { categories: rows } };
}

async function createCategory(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId, name } = parse(
    z.object({ storeId: idSchema, name: nonEmpty("Nome da categoria") }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, storeId, u);
  assertStoreWritable(store);
  const inserted = await db
    .insert(categories)
    .values({ storeId, name, createdAt: Date.now() })
    .returning();
  return { status: 201, body: { category: inserted[0] } };
}

async function renameCategory(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { id, name } = parse(
    z.object({ id: idSchema, name: nonEmpty("Nome da categoria") }),
    args,
  );
  const db = requireDb();
  const rows = await db.select().from(categories).where(eq(categories.id, id)).limit(1);
  const cat = rows[0];
  if (!cat) throw notFound("Categoria não encontrada.");
  const store = await loadOwnedStore(db, cat.storeId, u);
  assertStoreWritable(store);
  const updated = await db
    .update(categories)
    .set({ name })
    .where(eq(categories.id, id))
    .returning();
  return { status: 200, body: { category: updated[0] } };
}

async function deleteCategory(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { id } = parse(z.object({ id: idSchema }), args);
  const db = requireDb();
  const rows = await db.select().from(categories).where(eq(categories.id, id)).limit(1);
  const cat = rows[0];
  if (!cat) throw notFound("Categoria não encontrada.");
  const store = await loadOwnedStore(db, cat.storeId, u);
  assertStoreWritable(store);
  await db.delete(categories).where(eq(categories.id, id));
  return { status: 200, body: { ok: true } };
}

// --------------------------------------------------------- planos/pagtos --
async function getPlans() {
  return { status: 200, body: { plans: PLANS.map(planToJson) } };
}

async function createPayment(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId, planId, method } = parse(
    z.object({
      storeId: idSchema,
      planId: z.string().trim().min(1, "Informe o plano."),
      method: z.enum(["pix", "card"], { errorMap: () => ({ message: "Método inválido (pix ou card)." }) }),
    }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, storeId, u);
  const plan = getPlan(planId);
  if (!plan) throw badRequest("invalid_input", "Plano inválido.");
  // Checkout NÃO cobra de verdade: só registra aguardando liberação da ADM.
  const inserted = await db
    .insert(payments)
    .values({
      storeId: store.id,
      planId: plan.id,
      amountCents: plan.amountCents,
      method,
      status: "aguardando_provedor",
      createdAt: Date.now(),
    })
    .returning();
  return { status: 201, body: { payment: paymentJson(inserted[0]), plan: planToJson(plan) } };
}

async function listPayments(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId } = parse(storeIdSchema, args);
  const db = requireDb();
  await loadOwnedStore(db, storeId, u);
  const rows = await db
    .select()
    .from(payments)
    .where(eq(payments.storeId, storeId))
    .orderBy(desc(payments.createdAt));
  return { status: 200, body: { payments: rows.map(paymentJson) } };
}

// ------------------------------------------------------------------ admin --
async function adminListStores(_args: unknown, user: SessionUser | null) {
  requireAdmin(user);
  const db = requireDb();
  const rows = await db.select().from(stores).orderBy(desc(stores.createdAt));
  return { status: 200, body: { stores: rows.map(storeJson) } };
}

async function adminListPending(_args: unknown, user: SessionUser | null) {
  requireAdmin(user);
  const db = requireDb();
  const rows = await db
    .select()
    .from(payments)
    .where(eq(payments.status, "aguardando_provedor"))
    .orderBy(desc(payments.createdAt));
  const out = [];
  for (const p of rows) {
    const s = await db.select().from(stores).where(eq(stores.id, p.storeId)).limit(1);
    out.push({
      ...paymentJson(p),
      storeName: s[0]?.name ?? null,
      storeClientEmail: s[0]?.clientEmail ?? null,
    });
  }
  return { status: 200, body: { payments: out } };
}

function extendSubscription(store: StoreRow, days: number): { subscriptionEndsAt: number } {
  const base = Math.max(Date.now(), store.subscriptionEndsAt ?? 0);
  return { subscriptionEndsAt: base + days * DAY_MS };
}

async function adminActivate(args: unknown, user: SessionUser | null) {
  requireAdmin(user);
  const { storeId, days } = parse(
    z.object({ storeId: idSchema, days: z.number().int().min(1).max(3650) }),
    args,
  );
  const db = requireDb();
  const rows = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
  const store = rows[0];
  if (!store) throw notFound("Loja não encontrada.");
  const updated = await db
    .update(stores)
    .set({ subscriptionStatus: "active", ...extendSubscription(store, days) })
    .where(eq(stores.id, storeId))
    .returning();
  return { status: 200, body: { store: storeJson(updated[0]) } };
}

async function adminSetPlanDays(args: unknown, user: SessionUser | null) {
  requireAdmin(user);
  const { storeId, days } = parse(
    z.object({ storeId: idSchema, days: z.number().int().min(1).max(3650) }),
    args,
  );
  const db = requireDb();
  const rows = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
  if (!rows[0]) throw notFound("Loja não encontrada.");
  const updated = await db
    .update(stores)
    .set({ planDays: days })
    .where(eq(stores.id, storeId))
    .returning();
  return { status: 200, body: { store: storeJson(updated[0]) } };
}

async function getAdminFintech(_args: unknown, user: SessionUser | null) {
  requireAdmin(user);
  const db = requireDb();
  const rows = await db.select().from(adminSettings).orderBy(adminSettings.id).limit(1);
  const s = rows[0];
  return {
    status: 200,
    body: {
      fintech: s
        ? {
            provider: s.provider,
            accountName: s.accountName,
            accountEmail: s.accountEmail,
            pixKey: s.pixKey,
            paymentLink: s.paymentLink,
            accountId: s.accountId,
            connected: s.connected,
            updatedAt: s.updatedAt,
          }
        : null,
    },
  };
}

async function getPaymentInfo(_args: unknown, user: SessionUser | null) {
  // Acessível a qualquer usuário logado (tela de pagamento da lojista).
  // Retorna SOMENTE os dados públicos de pagamento da ADM — nunca expõe
  // accountEmail, accountId ou flags internas (esses ficam no getAdminFintech, ADM).
  requireAuth(user);
  const db = requireDb();
  const rows = await db.select().from(adminSettings).orderBy(adminSettings.id).limit(1);
  const s = rows[0];
  return {
    status: 200,
    body: {
      paymentInfo: s
        ? { accountName: s.accountName, pixKey: s.pixKey, paymentLink: s.paymentLink }
        : { accountName: null, pixKey: null, paymentLink: null },
    },
  };
}

async function saveAdminFintech(args: unknown, user: SessionUser | null) {
  requireAdmin(user);
  const data = parse(
    z.object({
      accountName: z.string().trim().optional(),
      accountEmail: z.string().trim().optional(),
      pixKey: z.string().trim().optional(),
      paymentLink: z.string().trim().optional(),
      accountId: z.string().trim().optional(),
    }),
    args,
  );
  const db = requireDb();
  const now = Date.now();
  const existing = await db.select().from(adminSettings).orderBy(adminSettings.id).limit(1);
  const values = {
    provider: "InfinityPay",
    accountName: data.accountName ?? null,
    accountEmail: data.accountEmail ?? null,
    pixKey: data.pixKey ?? null,
    paymentLink: data.paymentLink ?? null,
    accountId: data.accountId ?? null,
    connected: 1,
    updatedAt: now,
  };
  let row;
  if (existing[0]) {
    row = (
      await db.update(adminSettings).set(values).where(eq(adminSettings.id, existing[0].id)).returning()
    )[0];
  } else {
    row = (await db.insert(adminSettings).values(values).returning())[0];
  }
  return {
    status: 200,
    body: {
      fintech: {
        provider: row.provider,
        accountName: row.accountName,
        accountEmail: row.accountEmail,
        pixKey: row.pixKey,
        paymentLink: row.paymentLink,
        accountId: row.accountId,
        connected: row.connected,
        updatedAt: row.updatedAt,
      },
    },
  };
}

async function adminReleasePayment(args: unknown, user: SessionUser | null) {
  requireAdmin(user);
  const { paymentId } = parse(z.object({ paymentId: idSchema }), args);
  const db = requireDb();
  const prows = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
  const payment = prows[0];
  if (!payment) throw notFound("Pagamento não encontrado.");
  if (payment.status === "liberado") {
    return {
      status: 200,
      body: { payment: paymentJson(payment), alreadyReleased: true, releasedWithoutCharge: true },
    };
  }
  const plan = getPlan(payment.planId);
  const srows = await db.select().from(stores).where(eq(stores.id, payment.storeId)).limit(1);
  const store = srows[0];
  if (!store) throw notFound("Loja não encontrada.");
  const days = plan?.days ?? store.planDays ?? 30;
  const now = Date.now();
  const updatedPayment = (
    await db
      .update(payments)
      .set({ status: "liberado", releasedAt: now })
      .where(eq(payments.id, payment.id))
      .returning()
  )[0];
  const updatedStore = (
    await db
      .update(stores)
      .set({
        subscriptionStatus: "active",
        planId: payment.planId,
        planDays: days,
        ...extendSubscription(store, days),
      })
      .where(eq(stores.id, store.id))
      .returning()
  )[0];
  return {
    status: 200,
    body: {
      payment: paymentJson(updatedPayment),
      store: storeJson(updatedStore),
      releasedWithoutCharge: true,
    },
  };
}

// --------------------------------------------------------------- invoices --
async function listInvoices(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId } = parse(storeIdSchema, args);
  const db = requireDb();
  await loadOwnedStore(db, storeId, u);
  const rows = await db
    .select()
    .from(invoices)
    .where(eq(invoices.storeId, storeId))
    .orderBy(desc(invoices.createdAt));
  return {
    status: 200,
    body: {
      invoices: rows.map((r) => ({ ...r, items: safeParseItems(r.itemsJson) })),
    },
  };
}

function safeParseItems(json: string): unknown[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

const invoiceItemSchema = z.object({
  name: z.string().trim().min(1),
  quantity: z.number().int().min(1),
  unitPriceCents: z.number().int().min(0),
});

async function createInvoice(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const data = parse(
    z.object({
      storeId: idSchema,
      saleId: z.number().int().positive().optional(),
      customerName: z.string().trim().optional(),
      customerDocument: z.string().trim().optional(),
      amountCents: z.number().int().min(0).optional(),
      items: z.array(invoiceItemSchema).optional(),
    }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, data.storeId, u);
  assertStoreWritable(store);

  let items = data.items ?? [];
  let amountCents = data.amountCents ?? 0;
  if (data.saleId) {
    const srows = await db.select().from(sales).where(eq(sales.id, data.saleId)).limit(1);
    const sale = srows[0];
    if (!sale || sale.storeId !== store.id) throw notFound("Venda não encontrada.");
    if (items.length === 0) {
      items = [{ name: sale.productName, quantity: sale.quantity, unitPriceCents: sale.unitPriceCents }];
    }
    if (data.amountCents === undefined) amountCents = sale.totalCents;
  }
  if (items.length === 0 && amountCents === 0) {
    throw badRequest("invalid_input", "Informe itens ou valor da nota.");
  }
  if (items.length > 0 && data.amountCents === undefined && !data.saleId) {
    amountCents = items.reduce((acc, it) => acc + it.quantity * it.unitPriceCents, 0);
  }

  // Numeração: usa o próximo número do config fiscal; senão, max+1 da loja.
  const frows = await db
    .select()
    .from(fiscalConfigs)
    .where(eq(fiscalConfigs.storeId, store.id))
    .limit(1);
  const fiscal = frows[0];
  let number: number;
  const series = fiscal?.series ?? "1";
  if (fiscal?.nextNumber) {
    number = fiscal.nextNumber;
    await db
      .update(fiscalConfigs)
      .set({ nextNumber: number + 1, updatedAt: Date.now() })
      .where(eq(fiscalConfigs.id, fiscal.id));
  } else {
    const maxRows = await db
      .select({ m: sql<number>`coalesce(max(${invoices.number}), 0)` })
      .from(invoices)
      .where(eq(invoices.storeId, store.id));
    number = Number(maxRows[0]?.m ?? 0) + 1;
  }

  const inserted = await db
    .insert(invoices)
    .values({
      storeId: store.id,
      saleId: data.saleId ?? null,
      number,
      series,
      type: "nfce",
      status: "pendente",
      customerName: data.customerName ?? null,
      customerDocument: data.customerDocument ?? null,
      amountCents,
      itemsJson: JSON.stringify(items),
      createdAt: Date.now(),
    })
    .returning();
  const inv = inserted[0];
  return { status: 201, body: { invoice: { ...inv, items } } };
}

async function cancelInvoice(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { id } = parse(z.object({ id: idSchema }), args);
  const db = requireDb();
  const rows = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
  const inv = rows[0];
  if (!inv) throw notFound("Nota não encontrada.");
  const store = await loadOwnedStore(db, inv.storeId, u);
  assertStoreWritable(store);
  const updated = await db
    .update(invoices)
    .set({ status: "cancelado" })
    .where(eq(invoices.id, id))
    .returning();
  return { status: 200, body: { invoice: { ...updated[0], items: safeParseItems(updated[0].itemsJson) } } };
}

async function getFiscalConfig(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId } = parse(storeIdSchema, args);
  const db = requireDb();
  await loadOwnedStore(db, storeId, u);
  const rows = await db
    .select()
    .from(fiscalConfigs)
    .where(eq(fiscalConfigs.storeId, storeId))
    .limit(1);
  return { status: 200, body: { fiscalConfig: rows[0] ?? null } };
}

async function saveFiscalConfig(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const data = parse(
    z.object({
      storeId: idSchema,
      document: z.string().trim().optional(),
      legalName: z.string().trim().optional(),
      address: z.string().trim().optional(),
      taxRegime: z.string().trim().optional(),
      stateRegistration: z.string().trim().optional(),
      series: z.string().trim().optional(),
      nextNumber: z.number().int().min(1).optional(),
    }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, data.storeId, u);
  assertStoreWritable(store);
  const now = Date.now();
  const values = {
    storeId: store.id,
    document: data.document ?? null,
    legalName: data.legalName ?? null,
    address: data.address ?? null,
    taxRegime: data.taxRegime ?? null,
    stateRegistration: data.stateRegistration ?? null,
    series: data.series ?? null,
    nextNumber: data.nextNumber ?? null,
    updatedAt: now,
  };
  const existing = await db
    .select()
    .from(fiscalConfigs)
    .where(eq(fiscalConfigs.storeId, store.id))
    .limit(1);
  let row;
  if (existing[0]) {
    row = (
      await db
        .update(fiscalConfigs)
        .set(values)
        .where(eq(fiscalConfigs.id, existing[0].id))
        .returning()
    )[0];
  } else {
    row = (await db.insert(fiscalConfigs).values({ ...values, createdAt: now }).returning())[0];
  }
  return { status: 200, body: { fiscalConfig: row } };
}

// ----------------------------------------------------------- payment links --
async function listPaymentLinks(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId } = parse(storeIdSchema, args);
  const db = requireDb();
  await loadOwnedStore(db, storeId, u);
  const rows = await db
    .select()
    .from(paymentLinks)
    .where(eq(paymentLinks.storeId, storeId))
    .orderBy(desc(paymentLinks.createdAt));
  return { status: 200, body: { paymentLinks: rows } };
}

async function createPaymentLink(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { storeId, title, amountCents, method } = parse(
    z.object({
      storeId: idSchema,
      title: nonEmpty("Título do link"),
      amountCents: z.number().int().min(0),
      method: z.enum(["pix", "card"]),
    }),
    args,
  );
  const db = requireDb();
  const store = await loadOwnedStore(db, storeId, u);
  assertStoreWritable(store);
  const inserted = await db
    .insert(paymentLinks)
    .values({ storeId: store.id, title, amountCents, method, createdAt: Date.now() })
    .returning();
  return { status: 201, body: { paymentLink: inserted[0] } };
}

async function deletePaymentLink(args: unknown, user: SessionUser | null) {
  const u = requireAuth(user);
  const { id } = parse(z.object({ id: idSchema }), args);
  const db = requireDb();
  const rows = await db.select().from(paymentLinks).where(eq(paymentLinks.id, id)).limit(1);
  const link = rows[0];
  if (!link) throw notFound("Link não encontrado.");
  const store = await loadOwnedStore(db, link.storeId, u);
  assertStoreWritable(store);
  await db.delete(paymentLinks).where(eq(paymentLinks.id, id));
  return { status: 200, body: { ok: true } };
}

// -------------------------------------------------------------- dispatch ---
export interface ActionResult {
  status: number;
  body: unknown;
  setCookie?: string;
}

type Handler = (
  args: unknown,
  user: SessionUser | null,
  token: string | null,
) => Promise<ActionResult>;

const HANDLERS: Record<string, Handler> = {
  signup: (a) => signup(a),
  login: (a) => login(a),
  logout: (a, u, t) => logout(a, u, t),
  getMe: (a, u) => getMe(a, u),
  changePassword: (a, u) => changePassword(a, u),
  listMyStores: (a, u) => listMyStores(a, u),
  createStore: (a, u) => createStore(a, u),
  updateStore: (a, u) => updateStore(a, u),
  setStoreLogo: (a, u) => setStoreLogo(a, u),
  setThemeColor: (a, u) => setThemeColor(a, u),
  setStoreContacts: (a, u) => setStoreContacts(a, u),
  setAnnouncement: (a, u) => setAnnouncement(a, u),
  startTrial: (a, u) => startTrial(a, u),
  getStorefront: (a) => getStorefront(a),
  listProducts: (a, u) => listProducts(a, u),
  createProduct: (a, u) => createProduct(a, u),
  updateProduct: (a, u) => updateProduct(a, u),
  deleteProduct: (a, u) => deleteProduct(a, u),
  uploadImage: (a, u) => uploadImage(a, u),
  listSales: (a, u) => listSales(a, u),
  createSale: (a, u) => createSale(a, u),
  listCategories: (a, u) => listCategories(a, u),
  createCategory: (a, u) => createCategory(a, u),
  renameCategory: (a, u) => renameCategory(a, u),
  deleteCategory: (a, u) => deleteCategory(a, u),
  getPlans: () => getPlans(),
  createPayment: (a, u) => createPayment(a, u),
  listPayments: (a, u) => listPayments(a, u),
  adminListStores: (a, u) => adminListStores(a, u),
  adminListPending: (a, u) => adminListPending(a, u),
  adminActivate: (a, u) => adminActivate(a, u),
  adminSetPlanDays: (a, u) => adminSetPlanDays(a, u),
  getAdminFintech: (a, u) => getAdminFintech(a, u),
  getPaymentInfo: (a, u) => getPaymentInfo(a, u),
  saveAdminFintech: (a, u) => saveAdminFintech(a, u),
  adminReleasePayment: (a, u) => adminReleasePayment(a, u),
  listInvoices: (a, u) => listInvoices(a, u),
  createInvoice: (a, u) => createInvoice(a, u),
  cancelInvoice: (a, u) => cancelInvoice(a, u),
  getFiscalConfig: (a, u) => getFiscalConfig(a, u),
  saveFiscalConfig: (a, u) => saveFiscalConfig(a, u),
  listPaymentLinks: (a, u) => listPaymentLinks(a, u),
  createPaymentLink: (a, u) => createPaymentLink(a, u),
  deletePaymentLink: (a, u) => deletePaymentLink(a, u),
};

export async function handleAction(
  action: string,
  args: unknown,
  user: SessionUser | null,
  token: string | null,
): Promise<ActionResult> {
  const handler = HANDLERS[action];
  if (!handler) throw new ApiError(400, "unknown_action", `Ação desconhecida: ${action}`);
  return handler(args, user, token);
}

export function listActionNames(): string[] {
  return Object.keys(HANDLERS);
}

// Re-export para o migrate/standalone não precisarem importar schema direto.
export { sessions };
