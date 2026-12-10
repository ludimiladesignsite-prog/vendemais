// Cliente HTTP do VendeMais: todas as chamadas passam por POST /actions
// com JSON { "action": "<nome>", ...args } e sessão por cookie httpOnly.
//
// CONTRATO DE RESPOSTA (server/src/actions.ts): o servidor devolve
// envelopes NOMEADOS — { user }, { stores }, { store }, { products },
// { plans }, { sales }, { categories }, { invoices }, { paymentLinks },
// { payments }, { fintech }, { fiscalConfig }, { payment }, { product },
// { category }, { invoice }, { paymentLink }, { sale } — e NUNCA uma
// chave "data". Por isso cada método abaixo informa a chave (pick) que
// deve ser desembrulhada; sem pick, devolve o corpo cru (usado nas
// respostas multi-chave como { store, trialEndsAt } ou { key, url }).
// Antes deste ajuste o client devolvia o envelope inteiro: getMe()
// entregava { user, userEmail } (e-mail undefined -> ADM não reconhecido)
// e listMyStores() entregava { stores: [] } (objeto, length undefined ->
// nem a lista nem o formulário "Crie sua primeira loja" renderizavam).

export interface ApiError {
  message: string;
}

export async function callAction<T = any>(
  action: string,
  args: Record<string, any> = {},
  pick?: string,
): Promise<T> {
  const res = await fetch('/actions', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...args }),
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(
      (data && (data.message || data.error)) ||
        `Falha na ação "${action}" (HTTP ${res.status})`,
    );
  }
  if (data && data.ok === false) {
    throw new Error(data.message || data.error || `Falha na ação "${action}"`);
  }
  const payload = data && 'data' in data ? data.data : data;
  return (pick ? payload?.[pick] : payload) as T;
}

// ---- Auth ----
export const api = {
  signup: (args: { name: string; email: string; password: string }) =>
    callAction('signup', args),
  login: (args: { email: string; password: string }) =>
    callAction('login', args),
  logout: () => callAction('logout'),
  getMe: () => callAction<User>('getMe', {}, 'user'),

  // ---- Stores ----
  listMyStores: () => callAction<Store[]>('listMyStores', {}, 'stores'),
  createStore: (args: { name: string; ownerName: string }) =>
    callAction<Store>('createStore', args, 'store'),
  updateStore: (args: { storeId: string | number } & Record<string, any>) =>
    callAction<Store>('updateStore', args, 'store'),
  setStoreLogo: (args: { storeId: string | number; imageBase64: string; ext: string }) =>
    callAction('setStoreLogo', args),
  setThemeColor: (args: { storeId: string | number; color: string }) =>
    callAction('setThemeColor', args, 'store'),
  setStoreContacts: (args: {
    storeId: string | number;
    instagram?: string;
    whatsapp?: string;
    pixKey?: string;
    cardLink?: string;
  }) => callAction('setStoreContacts', args, 'store'),
  setAnnouncement: (args: { storeId: string | number; announcement: string }) =>
    callAction('setAnnouncement', args, 'store'),
  startTrial: (args: { storeId: string | number }) =>
    callAction('startTrial', args),
  getStorefront: (args: { storeId: string | number }) =>
    callAction('getStorefront', args),

  // ---- Products ----
  listProducts: (args: { storeId: string | number; category?: string }) =>
    callAction<Product[]>('listProducts', args, 'products'),
  createProduct: (args: Record<string, any>) =>
    callAction<Product>('createProduct', args, 'product'),
  updateProduct: (args: { id: string | number } & Record<string, any>) =>
    callAction<Product>('updateProduct', args, 'product'),
  deleteProduct: (args: { id: string | number }) =>
    callAction('deleteProduct', args),
  uploadImage: (args: {
    storeId: string | number;
    kind: 'product' | 'logo' | 'banner';
    imageBase64: string;
    ext: string;
  }) => callAction<{ url?: string; imageUrl?: string }>('uploadImage', args),

  // ---- Sales ----
  listSales: (args: { storeId: string | number }) =>
    callAction<Sale[]>('listSales', args, 'sales'),
  createSale: (args: { storeId: string | number; productId: string | number; quantity: number }) =>
    callAction<Sale>('createSale', args, 'sale'),

  // ---- Categories ----
  listCategories: (args: { storeId: string | number }) =>
    callAction<Category[]>('listCategories', args, 'categories'),
  createCategory: (args: { storeId: string | number; name: string }) =>
    callAction<Category>('createCategory', args, 'category'),
  renameCategory: (args: { id: string | number; name: string }) =>
    callAction('renameCategory', args, 'category'),
  deleteCategory: (args: { id: string | number }) =>
    callAction('deleteCategory', args),

  // ---- Plans / payments ----
  getPlans: () => callAction<Plan[]>('getPlans', {}, 'plans'),
  createPayment: (args: { storeId: string | number; planId: string | number; method: string }) =>
    callAction<Payment>('createPayment', args),
  listPayments: (args: { storeId: string | number }) =>
    callAction<Payment[]>('listPayments', args, 'payments'),

  // ---- Admin ----
  adminListStores: () => callAction<Store[]>('adminListStores', {}, 'stores'),
  adminListPending: () => callAction<Payment[]>('adminListPending', {}, 'payments'),
  adminActivate: (args: { storeId: string | number; days: number }) =>
    callAction('adminActivate', args, 'store'),
  adminSetPlanDays: (args: { storeId: string | number; days: number }) =>
    callAction('adminSetPlanDays', args, 'store'),
  getAdminFintech: () => callAction<Fintech>('getAdminFintech', {}, 'fintech'),
  saveAdminFintech: (args: {
    accountName: string;
    accountEmail: string;
    pixKey: string;
    paymentLink: string;
    accountId: string;
  }) => callAction('saveAdminFintech', args, 'fintech'),
  adminReleasePayment: (args: { paymentId: string | number }) =>
    callAction('adminReleasePayment', args),

  // ---- Invoices ----
  listInvoices: (args: { storeId: string | number }) =>
    callAction<Invoice[]>('listInvoices', args, 'invoices'),
  createInvoice: (args: Record<string, any>) =>
    callAction<Invoice>('createInvoice', args, 'invoice'),
  cancelInvoice: (args: { id: string | number }) =>
    callAction('cancelInvoice', args, 'invoice'),
  getFiscalConfig: (args: { storeId: string | number }) =>
    callAction<FiscalConfig>('getFiscalConfig', args, 'fiscalConfig'),
  saveFiscalConfig: (args: { storeId: string | number } & Record<string, any>) =>
    callAction('saveFiscalConfig', args, 'fiscalConfig'),

  // ---- Payment links (cobranças) ----
  listPaymentLinks: (args: { storeId: string | number }) =>
    callAction<PaymentLink[]>('listPaymentLinks', args, 'paymentLinks'),
  createPaymentLink: (args: {
    storeId: string | number;
    title: string;
    amountCents: number;
    method: string;
  }) => callAction<PaymentLink>('createPaymentLink', args, 'paymentLink'),
  deletePaymentLink: (args: { id: string | number }) =>
    callAction('deletePaymentLink', args),
};

// ---- Tipos ----
export interface User {
  id: string | number;
  name: string;
  email: string;
  role?: string;
  isAdmin?: boolean;
}

export interface Store {
  id: string | number;
  name: string;
  ownerName?: string;
  ownerEmail?: string;
  email?: string;
  logoUrl?: string;
  logo?: string;
  themeColor?: string;
  color?: string;
  instagram?: string;
  whatsapp?: string;
  pixKey?: string;
  cardLink?: string;
  announcement?: string;
  plan?: string;
  planName?: string;
  planDaysLeft?: number;
  daysLeft?: number;
  trialEndsAt?: string | null;
  trialStartedAt?: string | null;
  status?: string;
  active?: boolean;
  releasedWithoutCharge?: boolean;
  createdAt?: string;
}

export interface Product {
  id: string | number;
  storeId?: string | number;
  name: string;
  priceCents: number;
  costCents?: number;
  stock: number;
  lowStockThreshold?: number;
  category?: string;
  color?: string;
  size?: string;
  sku?: string;
  description?: string;
  imageUrl?: string;
  image?: string;
}

export interface Sale {
  id: string | number;
  storeId?: string | number;
  productId?: string | number;
  productName?: string;
  name?: string;
  quantity: number;
  totalCents?: number;
  amountCents?: number;
  unitPriceCents?: number;
  createdAt?: string;
  date?: string;
}

export interface Category {
  id: string | number;
  storeId?: string | number;
  name: string;
}

export interface Plan {
  id: string | number;
  name: string;
  stores?: number;
  maxStores?: number;
  monthlyCents?: number;
  priceCents?: number;
  quarterlyCents?: number;
  annualCents?: number;
  monthly?: number;
  quarterly?: number;
  annual?: number;
}

export interface Payment {
  id: string | number;
  storeId?: string | number;
  storeName?: string;
  userEmail?: string;
  email?: string;
  planId?: string | number;
  planName?: string;
  method?: string;
  status?: string;
  amountCents?: number;
  createdAt?: string;
}

export interface Fintech {
  accountName?: string;
  accountEmail?: string;
  pixKey?: string;
  paymentLink?: string;
  accountId?: string;
}

export interface Invoice {
  id: string | number;
  storeId?: string | number;
  saleId?: string | number;
  number?: string | number;
  customerName?: string;
  customerDocument?: string;
  amountCents?: number;
  totalCents?: number;
  items?: any[];
  status?: string;
  type?: string;
  createdAt?: string;
}

export interface FiscalConfig {
  cnpj?: string;
  cpf?: string;
  document?: string;
  legalName?: string;
  razaoSocial?: string;
  address?: string;
  enderecoFiscal?: string;
  taxRegime?: string;
  regimeTributario?: string;
  stateRegistration?: string;
  inscricaoEstadual?: string;
  series?: string;
  serie?: string;
  nextNumber?: number;
  proximoNumero?: number;
}

export interface PaymentLink {
  id: string | number;
  storeId?: string | number;
  title: string;
  amountCents: number;
  method: string;
  createdAt?: string;
}

export const ADMIN_EMAIL = 'ludimilatexto@gmail.com';

export function isAdminUser(u: User | null): boolean {
  if (!u) return false;
  return u.role === 'admin' || u.isAdmin === true || u.email === ADMIN_EMAIL;
}

export function formatBRL(cents: number | undefined | null): string {
  const v = (cents ?? 0) / 100;
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

import { prepareImageForUpload } from './imageCompress';

export function fileToBase64(file: File): Promise<{ base64: string; ext: string }> {
  // Comprime/redimensiona antes de gerar o base64 (ver imageCompress.ts):
  // sem isso, fotos de celular estouram o limite de payload do Netlify
  // Functions. Imagens já pequenas seguem sem alteração.
  return prepareImageForUpload(file);
}

export function marginPct(priceCents: number, costCents: number): number {
  if (!costCents || costCents <= 0) return 0;
  return ((priceCents - costCents) / costCents) * 100;
}
