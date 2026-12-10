import {
  bigint,
  integer,
  pgTable,
  serial,
  text,
} from "drizzle-orm/pg-core";

/**
 * Esquema do banco (Postgres). Timestamps unix em milissegundos (BIGINT),
 * valores monetários em centavos (INT). Espelha as migrations em drizzle-pg/.
 */

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  role: text("role").notNull(), // 'admin' | 'client'
  storeId: integer("store_id"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const sessions = pgTable("sessions", {
  id: serial("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: integer("user_id").notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const stores = pgTable("stores", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  ownerName: text("owner_name"),
  subscriptionStatus: text("subscription_status").notNull().default("active"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  planId: text("plan_id"),
  planDays: integer("plan_days"),
  subscriptionEndsAt: bigint("subscription_ends_at", { mode: "number" }),
  logoBlobKey: text("logo_blob_key"),
  themeColor: text("theme_color"),
  instagram: text("instagram"),
  whatsapp: text("whatsapp"),
  pixKey: text("pix_key"),
  cardLink: text("card_link"),
  bannerBlobKey: text("banner_blob_key"),
  announcement: text("announcement"),
  clientEmail: text("client_email"),
  trialEndsAt: bigint("trial_ends_at", { mode: "number" }),
  trialUsed: integer("trial_used").notNull().default(0),
});

export const userStores = pgTable("user_stores", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  storeId: integer("store_id").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const products = pgTable("products", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull(),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  stock: integer("stock").notNull().default(0),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(3),
  imageBlobKey: text("image_blob_key"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  featured: integer("featured").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  category: text("category"),
  color: text("color"),
  size: text("size"),
  sku: text("sku"),
  description: text("description"),
  costCents: integer("cost_cents"),
});

export const sales = pgTable("sales", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull(),
  productId: integer("product_id").notNull(),
  productName: text("product_name").notNull(),
  quantity: integer("quantity").notNull(),
  unitPriceCents: integer("unit_price_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  soldAt: bigint("sold_at", { mode: "number" }).notNull(),
});

export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull(),
  planId: text("plan_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  method: text("method").notNull(), // 'pix' | 'card'
  status: text("status").notNull().default("aguardando_provedor"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  releasedAt: bigint("released_at", { mode: "number" }),
});

export const paymentLinks = pgTable("payment_links", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull(),
  title: text("title").notNull(),
  amountCents: integer("amount_cents").notNull(),
  method: text("method").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull(),
  name: text("name").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const adminSettings = pgTable("admin_settings", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull().default("InfinityPay"),
  accountName: text("account_name"),
  accountEmail: text("account_email"),
  pixKey: text("pix_key"),
  paymentLink: text("payment_link"),
  accountId: text("account_id"),
  connected: integer("connected").notNull().default(0),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const invoices = pgTable("invoices", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull(),
  saleId: integer("sale_id"),
  number: integer("number"),
  series: text("series"),
  type: text("type").notNull().default("nfce"),
  status: text("status").notNull().default("pendente"),
  customerName: text("customer_name"),
  customerDocument: text("customer_document"),
  amountCents: integer("amount_cents").notNull().default(0),
  itemsJson: text("items_json").notNull().default("[]"),
  emittedAt: bigint("emitted_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const fiscalConfigs = pgTable("fiscal_configs", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull(),
  document: text("document"),
  legalName: text("legal_name"),
  address: text("address"),
  taxRegime: text("tax_regime"),
  stateRegistration: text("state_registration"),
  series: text("series"),
  nextNumber: integer("next_number"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
