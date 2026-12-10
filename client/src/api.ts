// Cliente HTTP do VendeMais: todas as chamadas passam por POST /actions
// com JSON { "action": "<nome>", ...args } e sessão por cookie httpOnly.

export interface ApiError {
  message: string;
}

export async function callAction<T = any>(
  action: string,
  args: Record<string, any> = {},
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
      (data && (data.error || data.message)) ||
        `Falha na ação "${action}" (HTTP ${res.status})`,
    );
  }
  if (data && data.ok === false) {
    throw new Error(data.error || data.message || `Falha na ação "${action}"`);
  }
  return (data && 'data' in data ? data.data : data) as T;
}

// ---- Auth ----
export const api = {
  signup: (args: { name: string; email: string; password: string }) =>
    callAction('signup', args),
  login: (args: { email: string; password: string }) =>
    callAction('login', args),
  logout: () => callAction('logout'),
  getMe: () => callAction<User>('getMe'),

  // ---- Stores ----
  listMyStores: () => callAction<Store[]>('listMyStores'),
  createStore: (args: { name: string; ownerName: string }) =>
    callAction<Store>('createStore', args),
  updateStore: (args: { storeId: string | number } & Record<string, any>) =>
    callAction<Store>('updateStore', args),
  setStoreLogo: (args: { storeId: string | number; imageBase64: string; ext: string }) =>
    callAction('setStoreLogo', args),
  setThemeColor: (args: { storeId: string | number; color: string }) =>
    callAction('setThemeColor', args),
  setStoreContacts: (args: {
    storeId: string | number;
    instagram?: string;
    whatsapp?: string;
    pixKey?: string;
    cardLink?: string;
  }) => callAction('setStoreContacts', args),
  setAnnouncement: (args: { storeId: string | number; announcement: string }) =>
    callAction('setAnnouncement', args),
  startTrial: (args: { storeId: string | number }) =>
    callAction('startTrial', args),
  getStorefront: (args: { storeId: string | number }) =>
    callAction('getStorefront', args),

  // ---- Products ----
  listProducts: (args: { storeId: string | number; category?: string }) =>
    callAction<Product[]>('listProducts', args),
  createProduct: (args: Record<string, any>) =>
    callAction<Product>('createProduct', args),
  updateProduct: (args: { id: string | number } & Record<string, any>) =>
    callAction<Product>('updateProduct', args),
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
    callAction<Sale[]>('listSales', args),
  createSale: (args: { storeId: string | number; productId: string | number; quantity: number }) =>
    callAction<Sale>('createSale', args),

  // ---- Categories ----
  listCategories: (args: { storeId: string | number }) =>
    callAction<Category[]>('listCategories', args),
  createCategory: (args: { storeId: string | number; name: string }) =>
    callAction<Category>('createCategory', args),
  renameCategory: (args: { id: string | number; name: string }) =>
    callAction('renameCategory', args),
  deleteCategory: (args: { id: string | number }) =>
    callAction('deleteCategory', args),

  // ---- Plans / payments ----
  getPlans: () => callAction<Plan[]>('getPlans'),
  createPayment: (args: { storeId: string | number; planId: string | number; method: string }) =>
    callAction<Payment>('createPayment', args),
  listPayments: (args: { storeId: string | number }) =>
    callAction<Payment[]>('listPayments', args),

  // ---- Admin ----
  adminListStores: () => callAction<Store[]>('adminListStores'),
  adminListPending: () => callAction<Payment[]>('adminListPending'),
  adminActivate: (args: { storeId: string | number; days: number }) =>
    callAction('adminActivate', args),
  adminSetPlanDays: (args: { storeId: string | number; days: number }) =>
    callAction('adminSetPlanDays', args),
  getAdminFintech: () => callAction<Fintech>('getAdminFintech'),
  saveAdminFintech: (args: {
    accountName: string;
    accountEmail: string;
    pixKey: string;
    paymentLink: string;
    accountId: string;
  }) => callAction('saveAdminFintech', args),
  adminReleasePayment: (args: { paymentId: string | number }) =>
    callAction('adminReleasePayment', args),

  // ---- Invoices ----
  listInvoices: (args: { storeId: string | number }) =>
    callAction<Invoice[]>('listInvoices', args),
  createInvoice: (args: Record<string, any>) =>
    callAction<Invoice>('createInvoice', args),
  cancelInvoice: (args: { id: string | number }) =>
    callAction('cancelInvoice', args),
  getFiscalConfig: (args: { storeId: string | number }) =>
    callAction<FiscalConfig>('getFiscalConfig', args),
  saveFiscalConfig: (args: { storeId: string | number } & Record<string, any>) =>
    callAction('saveFiscalConfig', args),

  // ---- Payment links (cobranças) ----
  listPaymentLinks: (args: { storeId: string | number }) =>
    callAction<PaymentLink[]>('listPaymentLinks', args),
  createPaymentLink: (args: {
    storeId: string | number;
    title: string;
    amountCents: number;
    method: string;
  }) => callAction<PaymentLink>('createPaymentLink', args),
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

export function fileToBase64(file: File): Promise<{ base64: string; ext: string }> {
  const ext = (file.name.split('.').pop() || 'png').toLowerCase();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve({ base64, ext });
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

export function marginPct(priceCents: number, costCents: number): number {
  if (!costCents || costCents <= 0) return 0;
  return ((priceCents - costCents) / costCents) * 100;
}
