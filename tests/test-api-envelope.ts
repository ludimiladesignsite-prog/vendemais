// NOTA: este arquivo fica em tests/ (fora do "include" do tsconfig da
// raiz) porque importa client/src/api.ts, que por sua vez importa
// imageCompress.ts — código de navegador (DOM). Dentro de scripts/ ele
// quebraria o `tsc --noEmit` da raiz.
// Teste de regressão do contrato de resposta entre server e client.
// Roda com o Bun, SEM banco e SEM deploy:
//   bun run tests/test-api-envelope.ts   (ou: bun run test:api-envelope)
//
// O defeito que este teste cobre (2026-12-10, teste Live no Netlify):
// o servidor (server/src/actions.ts) devolve envelopes NOMEADOS —
// { user }, { stores }, { store }, { products }, { plans } etc. — e nunca
// uma chave "data". O client (client/src/api.ts) devolvia o envelope
// inteiro: getMe() entregava { user, userEmail } (e-mail undefined ->
// ADM não reconhecida) e listMyStores() entregava { stores: [] }
// (objeto, length undefined -> nem a lista nem o formulário "Crie sua
// primeira loja" renderizavam na tela "Suas lojas").
//
// O teste simula o fetch com corpos EXATAMENTE como o servidor devolve
// e confere que cada método da api desembrulha a chave certa.

import { api, isAdminUser, ADMIN_EMAIL } from "../client/src/api";

export {}; // torna o arquivo um módulo (top-level await liberado no tsc)

let pass = 0;
let fail = 0;

function check(name: string, cond: boolean, detail = ""): void {
  if (cond) {
    pass++;
    console.log("PASS", name);
  } else {
    fail++;
    console.log("FAIL", name, "->", detail);
  }
}

function eq(a: unknown, b: unknown, name: string): void {
  check(name, JSON.stringify(a) === JSON.stringify(b), `esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`);
}

// --- fetch simulado: corpos com o formato real do servidor ---------------
const adminUser = { id: 1, name: "Ludimila", email: ADMIN_EMAIL, role: "admin", storeId: null };
const clientUser = { id: 2, name: "Loja Teste", email: "teste.lojista@example.com", role: "client", storeId: null };
const storeA = { id: 10, name: "Bella Modas", planDaysLeft: 0, status: "active" };
const productA = { id: 5, storeId: 10, name: "Vestido Floral", priceCents: 12990, stock: 3 };
const planA = { id: "solo_mensal", name: "1 loja — Mensal", monthlyCents: 3990 };
const fintechA = { accountName: "Ludimila Agency", pixKey: "123", paymentLink: "", accountId: "" };
const fiscalA = { cnpj: "", razaoSocial: "Loja Teste LTDA" };

const bodies: Record<string, unknown> = {
  signup: { user: clientUser, userEmail: clientUser.email },
  login: { user: adminUser, userEmail: adminUser.email },
  getMe: { user: adminUser, userEmail: adminUser.email },
  listMyStores: { stores: [] },
  createStore: { store: storeA },
  listProducts: { products: [productA] },
  listSales: { sales: [] },
  listCategories: { categories: [] },
  listInvoices: { invoices: [] },
  listPaymentLinks: { paymentLinks: [] },
  listPayments: { payments: [] },
  getPlans: { plans: [planA] },
  getFiscalConfig: { fiscalConfig: fiscalA },
  getAdminFintech: { fintech: fintechA },
  adminListStores: { stores: [storeA] },
  adminListPending: { payments: [] },
  updateStore: { store: storeA },
  createProduct: { product: productA },
  createSale: { sale: { id: 7, quantity: 2 } },
  createCategory: { category: { id: 3, name: "Vestidos" } },
  createInvoice: { invoice: { id: 9, number: 1 } },
  createPaymentLink: { paymentLink: { id: 4, title: "Cobrança", amountCents: 5000, method: "pix" } },
  cancelInvoice: { invoice: { id: 9, number: 1, status: "cancelada" } },
  saveFiscalConfig: { fiscalConfig: fiscalA },
  adminActivate: { store: storeA },
  saveAdminFintech: { fintech: fintechA },
};

(globalThis as any).fetch = async (_url: string, init: any) => {
  const payload = JSON.parse(String(init?.body ?? "{}"));
  const body = bodies[payload.action];
  if (body === undefined) {
    return new Response(JSON.stringify({ error: "unknown_action", message: "Ação desconhecida." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

// --- fluxo do usuário novo: signup -> getMe -> listar lojas -> criar loja ---
const signed = await api.signup({ name: "Loja Teste", email: "teste.lojista@example.com", password: "Teste1234" });
eq((signed as any)?.user?.email, "teste.lojista@example.com", "signup devolve envelope {user} (bruto, sem pick)");

const me = await api.getMe();
eq(me.email, ADMIN_EMAIL, "getMe desembrulha {user} (e-mail presente)");
eq(me.role, "admin", "getMe desembrulha {user} (role admin)");
check("isAdminUser reconhece o e-mail da ADM", isAdminUser(me) === true, JSON.stringify(me));

const empty = await api.listMyStores();
check("listMyStores vazia devolve ARRAY (não o objeto {stores})", Array.isArray(empty), typeof empty);
eq(empty.length, 0, "listMyStores vazia tem length 0");
check("com lista vazia, o formulário 'Crie sua primeira loja' renderiza (length < 3)", empty.length < 3);

const created = await api.createStore({ name: "Bella Modas", ownerName: "Loja Teste" });
eq(created.id, 10, "createStore desembrulha {store} (id presente)");
eq(created.name, "Bella Modas", "createStore desembrulha {store} (nome presente)");

const prods = await api.listProducts({ storeId: 10 });
check("listProducts devolve ARRAY", Array.isArray(prods), typeof prods);
eq(prods.length, 1, "listProducts tem 1 produto");
eq(prods[0]?.name, "Vestido Floral", "listProducts desembrulha {products}");

const plans = await api.getPlans();
check("getPlans devolve ARRAY", Array.isArray(plans), typeof plans);
eq(plans[0]?.id, "solo_mensal", "getPlans desembrulha {plans}");

const sales = await api.listSales({ storeId: 10 });
check("listSales devolve ARRAY", Array.isArray(sales), typeof sales);
const cats = await api.listCategories({ storeId: 10 });
check("listCategories devolve ARRAY", Array.isArray(cats), typeof cats);
const invs = await api.listInvoices({ storeId: 10 });
check("listInvoices devolve ARRAY", Array.isArray(invs), typeof invs);
const links = await api.listPaymentLinks({ storeId: 10 });
check("listPaymentLinks devolve ARRAY", Array.isArray(links), typeof links);
const pays = await api.listPayments({ storeId: 10 });
check("listPayments devolve ARRAY", Array.isArray(pays), typeof pays);

const ft = await api.getAdminFintech();
eq(ft?.accountName, "Ludimila Agency", "getAdminFintech desembrulha {fintech}");
const fc = await api.getFiscalConfig({ storeId: 10 });
eq(fc?.razaoSocial, "Loja Teste LTDA", "getFiscalConfig desembrulha {fiscalConfig}");

const admStores = await api.adminListStores();
check("adminListStores devolve ARRAY", Array.isArray(admStores), typeof admStores);
const pending = await api.adminListPending();
check("adminListPending devolve ARRAY", Array.isArray(pending), typeof pending);

const upd = await api.updateStore({ storeId: 10, name: "Bella Modas" });
eq(upd?.id, 10, "updateStore desembrulha {store}");
const prod = await api.createProduct({ storeId: 10, name: "Vestido", priceCents: 12990, stock: 3 });
eq(prod?.id, 5, "createProduct desembrulha {product}");
const sale = await api.createSale({ storeId: 10, productId: 5, quantity: 2 });
eq(sale?.quantity, 2, "createSale desembrulha {sale}");
const cat = await api.createCategory({ storeId: 10, name: "Vestidos" });
eq(cat?.name, "Vestidos", "createCategory desembrulha {category}");
const inv = await api.createInvoice({ storeId: 10, amountCents: 25980 });
eq(inv?.number, 1, "createInvoice desembrulha {invoice}");
const pl = await api.createPaymentLink({ storeId: 10, title: "Cobrança", amountCents: 5000, method: "pix" });
eq(pl?.title, "Cobrança", "createPaymentLink desembrulha {paymentLink}");
const cancelled = await api.cancelInvoice({ id: 9 });
eq(cancelled?.status, "cancelada", "cancelInvoice desembrulha {invoice}");
const savedFc = await api.saveFiscalConfig({ storeId: 10, razaoSocial: "Loja Teste LTDA" });
eq(savedFc?.razaoSocial, "Loja Teste LTDA", "saveFiscalConfig desembrulha {fiscalConfig}");
const activated = await api.adminActivate({ storeId: 10, days: 30 });
eq(activated?.id, 10, "adminActivate desembrulha {store}");
const savedFt = await api.saveAdminFintech({ accountName: "Ludimila Agency", accountEmail: "", pixKey: "123", paymentLink: "", accountId: "" });
eq(savedFt?.pixKey, "123", "saveAdminFintech desembrulha {fintech}");

// --- erro HTTP continua lançando com a mensagem do servidor ---------------
(globalThis as any).fetch = async () =>
  new Response(JSON.stringify({ error: "unauthorized", message: "Não autenticado." }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
let threw = "";
try {
  await api.getMe();
} catch (e: any) {
  threw = e.message;
}
eq(threw, "Não autenticado.", "resposta 401 lança a mensagem do servidor");

console.log(`\n${pass} PASS, ${fail} FAIL`);
if (fail > 0) process.exit(1);
