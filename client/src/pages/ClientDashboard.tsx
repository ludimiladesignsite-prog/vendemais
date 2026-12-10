import { useEffect, useMemo, useState } from 'react';
import {
  api,
  callAction,
  formatBRL,
  marginPct,
  type Category,
  type Fintech,
  type FiscalConfig,
  type Invoice,
  type Payment,
  type PaymentLink,
  type Plan,
  type Product,
  type Sale,
  type Store,
  type User,
} from '../api';
import { Field, Modal } from '../components/ui';
import { prepareImageForUpload } from '../imageCompress';
import { Logo } from '../components/Logo';

export type ClientTab =
  | 'home'
  | 'painel'
  | 'vendas'
  | 'produtos'
  | 'catalogo'
  | 'notas'
  | 'cobrancas'
  | 'planos';

const TABS: { id: ClientTab; label: string }[] = [
  { id: 'home', label: '🏠 Home' },
  { id: 'painel', label: '📊 Painel' },
  { id: 'vendas', label: '🛍️ Vendas' },
  { id: 'produtos', label: '📦 Produtos' },
  { id: 'catalogo', label: '🛒 Catálogo' },
  { id: 'notas', label: '🧾 Notas' },
  { id: 'cobrancas', label: '💳 Cobranças' },
  { id: 'planos', label: '⭐ Planos' },
];

const THEME_COLORS = ['#0e9f6e', '#067a52', '#ec4899', '#d6247f', '#7c3aed', '#2563eb', '#ea580c', '#111827'];

export function parseBRLToCents(value: string): number {
  const clean = value.replace(/[^\d,.-]/g, '').replace('.', '').replace(',', '.');
  const n = parseFloat(clean);
  if (Number.isNaN(n)) return 0;
  return Math.round(n * 100);
}

export function centsToBRLInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function saleTotal(s: Sale): number {
  if (typeof s.totalCents === 'number') return s.totalCents;
  if (typeof s.amountCents === 'number') return s.amountCents;
  return (s.unitPriceCents ?? 0) * s.quantity;
}

function saleName(s: Sale): string {
  return s.productName || s.name || 'Produto';
}

function trialRemainingMs(store: Store): number | null {
  if (!store.trialEndsAt) return null;
  const ms = new Date(store.trialEndsAt).getTime() - Date.now();
  return ms > 0 ? ms : 0;
}

function fmtCountdown(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const FALLBACK_PLANS: Plan[] = [
  {
    id: 'solo',
    name: '1 loja',
    maxStores: 1,
    monthlyCents: 3990,
    quarterlyCents: 10770,
    annualCents: 38280,
  },
  {
    id: 'multi',
    name: 'Até 3 lojas',
    maxStores: 3,
    monthlyCents: 6990,
    quarterlyCents: 18870,
    annualCents: 67080,
  },
];

export default function ClientDashboard({
  user,
  store,
  stores,
  onSelectStore,
  onStoresChanged,
  onLogout,
  adminView = false,
  onExitAdminView,
}: {
  user: User;
  store: Store;
  stores: Store[];
  onSelectStore: (s: Store) => void;
  onStoresChanged: () => void;
  onLogout: () => void;
  adminView?: boolean;
  onExitAdminView?: () => void;
}) {
  const [tab, setTab] = useState<ClientTab>('home');
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [paymentLinks, setPaymentLinks] = useState<PaymentLink[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [plans, setPlans] = useState<Plan[]>(FALLBACK_PLANS);
  const [fiscal, setFiscal] = useState<FiscalConfig | null>(null);
  const [fintech, setFintech] = useState<Fintech | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(Date.now());

  const themeColor = store.themeColor || store.color || '#0e9f6e';

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  void now;

  const trialMs = trialRemainingMs(store);
  const trialActive = trialMs !== null && trialMs > 0;
  const planDays = store.planDaysLeft ?? store.daysLeft ?? 0;
  const planActive = store.status === 'active' || store.active === true || planDays > 0;
  const hasAccess = planActive || trialActive;

  async function refreshAll() {
    setLoading(true);
    setError('');
    try {
      const [prods, sls, cats, invs, links, pays] = await Promise.all([
        api.listProducts({ storeId: store.id }).catch(() => [] as Product[]),
        api.listSales({ storeId: store.id }).catch(() => [] as Sale[]),
        api.listCategories({ storeId: store.id }).catch(() => [] as Category[]),
        api.listInvoices({ storeId: store.id }).catch(() => [] as Invoice[]),
        api.listPaymentLinks({ storeId: store.id }).catch(() => [] as PaymentLink[]),
        api.listPayments({ storeId: store.id }).catch(() => [] as Payment[]),
      ]);
      setProducts(prods);
      setSales(sls);
      setCategories(cats);
      setInvoices(invs);
      setPaymentLinks(links);
      setPayments(pays);
      const [pl, fc] = await Promise.all([
        api.getPlans().catch(() => FALLBACK_PLANS),
        api.getFiscalConfig({ storeId: store.id }).catch(() => null),
      ]);
      if (pl && pl.length) setPlans(pl);
      setFiscal(fc);
      const ft = await api.getAdminFintech().catch(() => null);
      setFintech(ft);
    } catch (err: any) {
      setError(err.message || 'Falha ao carregar os dados da loja.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.id]);

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 4500);
  }

  // Aplica a cor do painel em toda a página
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', themeColor);
    return () => {
      document.documentElement.style.setProperty('--accent', '#0e9f6e');
    };
  }, [themeColor]);

  async function changeTheme(color: string) {
    try {
      await api.setThemeColor({ storeId: store.id, color });
      flash('Cor do painel atualizada!');
      onStoresChanged();
    } catch (err: any) {
      setError(err.message || 'Não foi possível trocar a cor.');
    }
  }

  const totals = useMemo(() => {
    const revenue = sales.reduce((acc, s) => acc + saleTotal(s), 0);
    const lowStock = products.filter((p) => p.stock <= (p.lowStockThreshold ?? 5)).length;
    return { revenue, salesCount: sales.length, productsCount: products.length, lowStock };
  }, [sales, products]);

  if (loading) {
    return (
      <div className="shell">
        <div className="main"><p>Carregando painel da loja…</p></div>
      </div>
    );
  }

  return (
    <div className="shell">
      {store.announcement && <div className="announcement-bar">📢 {store.announcement}</div>}
      <header className="topbar">
        <div className="brand-mini">
          <Logo size={36} />
          <span>
            Vende<em>Mais</em>
          </span>
        </div>
        <select
          value={String(store.id)}
          onChange={(e) => {
            const s = stores.find((x) => String(x.id) === e.target.value);
            if (s) onSelectStore(s);
          }}
          aria-label="Trocar de loja"
          title="Trocar de loja"
        >
          {stores.map((s) => (
            <option key={String(s.id)} value={String(s.id)}>
              🏬 {s.name}
            </option>
          ))}
        </select>
        {trialActive && trialMs !== null && (
          <span className="trial-pill">⏱️ Teste: {fmtCountdown(trialMs)}</span>
        )}
        {adminView && (
          <button className="btn btn-ghost btn-sm" onClick={onExitAdminView}>
            ← Voltar à ADM
          </button>
        )}
        <span className="spacer" />
        <span className="user-chip">
          {store.logoUrl || store.logo ? (
            <img src={store.logoUrl || store.logo} alt="" style={{ width: 30, height: 30, borderRadius: '50%', objectFit: 'cover', verticalAlign: 'middle', marginRight: 8 }} />
          ) : null}
          {store.name} · {user.name}
        </span>
        <button className="btn btn-ghost btn-sm" onClick={onLogout}>
          Sair
        </button>
      </header>

      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      <main className="main">
        {error && <div className="error-box">{error}</div>}
        {notice && <div className="ok-box">{notice}</div>}

        {!hasAccess && tab !== 'planos' ? (
          <LockedScreen store={store} onGoPlans={() => setTab('planos')} />
        ) : tab === 'home' ? (
          <HomeTab
            user={user}
            store={store}
            categories={categories}
            fiscal={fiscal}
            onStoresChanged={onStoresChanged}
            onRefresh={refreshAll}
            onGoTab={setTab}
            flash={flash}
            setError={setError}
            themeColor={themeColor}
            onChangeTheme={changeTheme}
          />
        ) : tab === 'painel' ? (
          <PainelTab totals={totals} sales={sales} products={products} store={store} />
        ) : tab === 'vendas' ? (
          <VendasTab store={store} products={products} sales={sales} onRefresh={refreshAll} flash={flash} setError={setError} onGoTab={setTab} />
        ) : tab === 'produtos' ? (
          <ProdutosTab store={store} products={products} categories={categories} onRefresh={refreshAll} flash={flash} setError={setError} />
        ) : tab === 'catalogo' ? (
          <CatalogoTab store={store} products={products} />
        ) : tab === 'notas' ? (
          <NotasTab store={store} invoices={invoices} sales={sales} fiscal={fiscal} onRefresh={refreshAll} flash={flash} setError={setError} />
        ) : tab === 'cobrancas' ? (
          <CobrancasTab store={store} links={paymentLinks} onRefresh={refreshAll} flash={flash} setError={setError} />
        ) : (
          <PlanosTab
            store={store}
            plans={plans}
            payments={payments}
            fintech={fintech}
            trialActive={trialActive}
            trialMs={trialMs}
            onRefresh={refreshAll}
            onStoresChanged={onStoresChanged}
            flash={flash}
            setError={setError}
          />
        )}
      </main>
    </div>
  );
}

function LockedScreen({ store, onGoPlans }: { store: Store; onGoPlans: () => void }) {
  return (
    <div className="card locked-wrap">
      <div className="big-emoji">🔒</div>
      <h1>Painel bloqueado</h1>
      <p className="sub">
        {store.trialEndsAt
          ? 'Seu teste gratuito de 10 minutos acabou.'
          : 'Esta loja ainda não tem um plano ativo.'}{' '}
        Ative um plano para voltar a usar o painel completo da <strong>{store.name}</strong>.
      </p>
      {store.releasedWithoutCharge && (
        <p>
          <span className="badge badge-amber">Liberada · cobrança pendente</span>
        </p>
      )}
      <button className="btn btn-pink" onClick={onGoPlans}>
        Ver planos e ativar
      </button>
    </div>
  );
}

// ---------------- Home ----------------

function HomeTab({
  user,
  store,
  categories,
  fiscal,
  onStoresChanged,
  onRefresh,
  onGoTab,
  flash,
  setError,
  themeColor,
  onChangeTheme,
}: {
  user: User;
  store: Store;
  categories: Category[];
  fiscal: FiscalConfig | null;
  onStoresChanged: () => void;
  onRefresh: () => void;
  onGoTab: (t: ClientTab) => void;
  flash: (m: string) => void;
  setError: (m: string) => void;
  themeColor: string;
  onChangeTheme: (c: string) => void;
}) {
  const [storeName, setStoreName] = useState(store.name);
  const [ownerName, setOwnerName] = useState(store.ownerName || '');
  const [instagram, setInstagram] = useState(store.instagram || '');
  const [whatsapp, setWhatsapp] = useState(store.whatsapp || '');
  const [pixKey, setPixKey] = useState(store.pixKey || '');
  const [cardLink, setCardLink] = useState(store.cardLink || '');
  const [announcement, setAnnouncement] = useState(store.announcement || '');
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [catName, setCatName] = useState('');
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [busy, setBusy] = useState(false);

  async function saveStoreData() {
    setBusy(true);
    try {
      await api.updateStore({ storeId: store.id, name: storeName, ownerName });
      flash('Dados da loja salvos!');
      onStoresChanged();
    } catch (err: any) {
      setError(err.message || 'Não foi possível salvar os dados da loja.');
    } finally {
      setBusy(false);
    }
  }

  async function saveContacts() {
    setBusy(true);
    try {
      await api.setStoreContacts({ storeId: store.id, instagram, whatsapp, pixKey, cardLink });
      flash('Contas de recebimento salvas!');
      onStoresChanged();
    } catch (err: any) {
      setError(err.message || 'Não foi possível salvar os contatos.');
    } finally {
      setBusy(false);
    }
  }

  async function saveAnnouncement() {
    try {
      await api.setAnnouncement({ storeId: store.id, announcement });
      flash('Aviso do catálogo atualizado!');
      onStoresChanged();
    } catch (err: any) {
      setError(err.message || 'Não foi possível salvar o aviso.');
    }
  }

  async function uploadLogo(file: File) {
    try {
      const { base64, ext } = await prepareImageForUpload(file);
      await api.setStoreLogo({ storeId: store.id, imageBase64: base64, ext });
      flash('Logo atualizada!');
      onStoresChanged();
    } catch (err: any) {
      setError(err.message || 'Não foi possível enviar a logo.');
    }
  }

  async function changePassword() {
    if (!curPass || !newPass) {
      setError('Informe a senha atual e a nova senha.');
      return;
    }
    if (newPass.length < 6) {
      setError('A nova senha precisa ter ao menos 6 caracteres.');
      return;
    }
    try {
      await callActionChangePassword(curPass, newPass);
      setCurPass('');
      setNewPass('');
      flash('Senha alterada com sucesso!');
    } catch (err: any) {
      setError(err.message || 'Não foi possível trocar a senha.');
    }
  }

  async function addCategory() {
    if (!catName.trim()) return;
    try {
      await api.createCategory({ storeId: store.id, name: catName.trim() });
      setCatName('');
      flash('Categoria criada!');
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível criar a categoria.');
    }
  }

  async function saveRenameCategory() {
    if (!editingCat || !editingCatName.trim()) return;
    try {
      await api.renameCategory({ id: editingCat.id, name: editingCatName.trim() });
      setEditingCat(null);
      flash('Categoria renomeada — os produtos foram atualizados.');
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível renomear a categoria.');
    }
  }

  async function removeCategory(c: Category) {
    if (!window.confirm(`Excluir a categoria "${c.name}"? Os produtos dela ficarão sem categoria.`)) return;
    try {
      await api.deleteCategory({ id: c.id });
      flash('Categoria excluída.');
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível excluir a categoria.');
    }
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Olá, {user.name} 👋</h1>
          <p>Gerencie sua loja {store.name} em um só lugar.</p>
        </div>
        <span className="badge badge-green">
          Plano: {store.planName || store.plan || 'Sem plano'} ·{' '}
          {(store.planDaysLeft ?? store.daysLeft ?? 0) > 0
            ? `${store.planDaysLeft ?? store.daysLeft} dia(s) restantes`
            : 'sem dias ativos'}
        </span>
      </div>

      <div className="grid2">
        <div className="card">
          <h2>👤 Dados da conta</h2>
          <p className="sub">{user.name} · {user.email}</p>
          <Field label="Senha atual">
            <input type="password" value={curPass} onChange={(e) => setCurPass(e.target.value)} placeholder="Senha atual" autoComplete="current-password" />
          </Field>
          <Field label="Nova senha">
            <input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="Nova senha (mín. 6 caracteres)" autoComplete="new-password" />
          </Field>
          <button className="btn btn-primary" onClick={changePassword}>Trocar senha</button>
        </div>

        <div className="card">
          <h2>🏬 Dados da loja</h2>
          <div className="row" style={{ marginBottom: 14 }}>
            {store.logoUrl || store.logo ? (
              <img className="logo-preview" src={store.logoUrl || store.logo} alt="Logo da loja" />
            ) : (
              <div className="logo-placeholder">{store.name.charAt(0).toUpperCase()}</div>
            )}
            <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
              📷 Trocar logo
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadLogo(f);
                }}
              />
            </label>
          </div>
          <Field label="Nome da loja">
            <input value={storeName} onChange={(e) => setStoreName(e.target.value)} />
          </Field>
          <Field label="Nome da lojista">
            <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
          </Field>
          <button className="btn btn-primary" onClick={saveStoreData} disabled={busy}>
            Salvar dados da loja
          </button>

          <h3 style={{ marginTop: 22 }}>🎨 Cor do painel</h3>
          <p className="sub">Escolha a cor do seu painel — ela muda na hora em todo o app.</p>
          <div className="color-swatches">
            {THEME_COLORS.map((c) => (
              <button
                key={c}
                className={`swatch ${themeColor.toLowerCase() === c ? 'on' : ''}`}
                style={{ background: c }}
                title={c}
                aria-label={`Cor ${c}`}
                onClick={() => void onChangeTheme(c)}
              />
            ))}
            <input
              type="color"
              className="color-input"
              value={themeColor}
              onChange={(e) => void onChangeTheme(e.target.value)}
              title="Escolher cor personalizada"
            />
            <span className="mono" style={{ fontSize: 13 }}>{themeColor}</span>
          </div>
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <h2>💰 Contas de recebimento</h2>
          <p className="sub">Usadas nas cobranças e no catálogo da loja.</p>
          <Field label="Instagram">
            <input value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="@sualoja" />
          </Field>
          <Field label="WhatsApp (só números, com DDD)">
            <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="Ex.: 55999999999" />
          </Field>
          <Field label="Chave Pix">
            <input value={pixKey} onChange={(e) => setPixKey(e.target.value)} placeholder="CPF, CNPJ, e-mail, telefone ou aleatória" />
          </Field>
          <Field label="Link de pagamento por cartão">
            <input value={cardLink} onChange={(e) => setCardLink(e.target.value)} placeholder="https://…" />
          </Field>
          <button className="btn btn-primary" onClick={saveContacts} disabled={busy}>
            Salvar contas de recebimento
          </button>
        </div>

        <div className="card">
          <h2>📢 Aviso do catálogo</h2>
          <p className="sub">Aparece no topo do seu catálogo para os clientes.</p>
          <Field label="Aviso">
            <input value={announcement} onChange={(e) => setAnnouncement(e.target.value)} placeholder="Ex.: Frete grátis acima de R$ 150!" maxLength={140} />
          </Field>
          <button className="btn btn-primary" onClick={saveAnnouncement}>Salvar aviso</button>

          <h3 style={{ marginTop: 22 }}>🏷️ Categorias</h3>
          <div className="row">
            <input
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nova categoria"
              style={{ flex: 1, padding: '11px 13px', border: '1.5px solid var(--line)', borderRadius: 12 }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void addCategory();
              }}
            />
            <button className="btn btn-pink" onClick={addCategory}>Criar</button>
          </div>
          {categories.length === 0 ? (
            <p className="empty">Nenhuma categoria ainda.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: '14px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {categories.map((c) => (
                <li key={String(c.id)} className="row" style={{ justifyContent: 'space-between', border: '1px solid var(--line)', borderRadius: 11, padding: '9px 12px' }}>
                  {editingCat?.id === c.id ? (
                    <>
                      <input value={editingCatName} onChange={(e) => setEditingCatName(e.target.value)} style={{ flex: 1, padding: '8px 10px', border: '1.5px solid var(--line)', borderRadius: 9 }} />
                      <button className="btn btn-primary btn-sm" onClick={saveRenameCategory}>Salvar</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setEditingCat(null)}>Cancelar</button>
                    </>
                  ) : (
                    <>
                      <strong>{c.name}</strong>
                      <span className="row">
                        <button className="btn btn-ghost btn-sm" onClick={() => { setEditingCat(c); setEditingCatName(c.name); }}>Renomear</button>
                        <button className="btn btn-danger btn-sm" onClick={() => void removeCategory(c)}>Excluir</button>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <CalculatorCard onApplyToProduct={() => onGoTab('produtos')} />

      <div className="grid2">
        <FiscalCard store={store} fiscal={fiscal} onRefresh={onRefresh} flash={flash} setError={setError} />
        <div className="card">
          <h2>⚡ Atalhos</h2>
          <p className="sub">Acesso rápido ao que você mais usa.</p>
          <div className="shortcut-grid">
            <button className="shortcut" onClick={() => onGoTab('produtos')}>➕ Novo produto</button>
            <button className="shortcut" onClick={() => onGoTab('vendas')}>🛍️ Registrar venda</button>
            <button className="shortcut" onClick={() => onGoTab('catalogo')}>🛒 Ver catálogo</button>
            <button className="shortcut" onClick={() => onGoTab('notas')}>🧾 Emitir nota</button>
            <button className="shortcut" onClick={() => onGoTab('cobrancas')}>💳 Nova cobrança</button>
            <button className="shortcut" onClick={() => onGoTab('planos')}>⭐ Ver planos</button>
          </div>
        </div>
      </div>
    </div>
  );
}

async function callActionChangePassword(currentPassword: string, newPassword: string) {
  return callAction('changePassword', { currentPassword, newPassword });
}

// ---------------- Calculadora ----------------

function CalculatorCard({ onApplyToProduct }: { onApplyToProduct: () => void }) {
  const [cost, setCost] = useState('20,00');
  const [shipping, setShipping] = useState('0,00');
  const [pixFee, setPixFee] = useState('0');
  const [cardFee, setCardFee] = useState('3,5');
  const [margin, setMargin] = useState('40');
  const [applied, setApplied] = useState('');

  const costC = parseBRLToCents(cost);
  const shipC = parseBRLToCents(shipping);
  const base = costC + shipC;
  const pixRate = parseFloat(pixFee.replace(',', '.')) || 0;
  const cardRate = parseFloat(cardFee.replace(',', '.')) || 0;
  const marginRate = parseFloat(margin.replace(',', '.')) || 0;

  function idealPrice(feePct: number): number {
    const denom = 1 - feePct / 100 - marginRate / 100;
    if (denom <= 0) return 0;
    return Math.round(base / denom);
  }
  const pixPrice = idealPrice(pixRate);
  const cardPrice = idealPrice(cardRate);
  const pixProfit = pixPrice - base - Math.round((pixPrice * pixRate) / 100);
  const cardProfit = cardPrice - base - Math.round((cardPrice * cardRate) / 100);

  return (
    <div className="card">
      <h2>🧮 Calculadora de precificação</h2>
      <p className="sub">Descubra o preço ideal no Pix e no cartão, já com frete, taxas e a margem que você quer lucrar.</p>
      <div className="field-row3">
        <Field label="Custo do produto (R$)">
          <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" />
        </Field>
        <Field label="Frete por peça (R$)">
          <input value={shipping} onChange={(e) => setShipping(e.target.value)} inputMode="decimal" />
        </Field>
        <Field label="Margem desejada (%)">
          <input value={margin} onChange={(e) => setMargin(e.target.value)} inputMode="decimal" />
        </Field>
      </div>
      <div className="field-row">
        <Field label="Taxa Pix (%)">
          <input value={pixFee} onChange={(e) => setPixFee(e.target.value)} inputMode="decimal" />
        </Field>
        <Field label="Taxa cartão (%)">
          <input value={cardFee} onChange={(e) => setCardFee(e.target.value)} inputMode="decimal" />
        </Field>
      </div>
      {base > 0 && (marginRate + Math.max(pixRate, cardRate) < 100) ? (
        <div className="grid2">
          <div className="calc-result">
            <div style={{ fontWeight: 800 }}>💚 Preço ideal no Pix</div>
            <div className="big">{formatBRL(pixPrice)}</div>
            <div style={{ fontSize: 14, color: '#66756d' }}>
              Lucro por peça: <strong>{formatBRL(pixProfit)}</strong>
            </div>
          </div>
          <div className="calc-result">
            <div style={{ fontWeight: 800 }}>💗 Preço ideal no cartão</div>
            <div className="big pink">{formatBRL(cardPrice)}</div>
            <div style={{ fontSize: 14, color: '#66756d' }}>
              Lucro por peça: <strong>{formatBRL(cardProfit)}</strong>
            </div>
          </div>
        </div>
      ) : (
        <p className="empty">Ajuste os valores: a soma da margem com as taxas não pode passar de 100%.</p>
      )}
      <p style={{ marginTop: 14, fontSize: 14, color: '#66756d' }}>
        Para aplicar o preço calculado a um produto, vá em <strong>Produtos</strong> e edite o preço de venda.
        {applied && <span> {applied}</span>}
      </p>
      <button className="btn btn-primary" onClick={() => { setApplied('Preço Pix sugerido: ' + formatBRL(pixPrice) + ' · cartão: ' + formatBRL(cardPrice) + '.'); onApplyToProduct(); }}>
        Aplicar preço calculado a um produto →
      </button>
    </div>
  );
}

// ---------------- Fiscal ----------------

export function FiscalCard({
  store,
  fiscal,
  onRefresh,
  flash,
  setError,
}: {
  store: Store;
  fiscal: FiscalConfig | null;
  onRefresh: () => void;
  flash: (m: string) => void;
  setError: (m: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FiscalConfig>(fiscal || {});
  useEffect(() => {
    if (fiscal) setForm(fiscal);
  }, [fiscal]);

  const doc = form.document || form.cnpj || form.cpf || '';
  const legal = form.legalName || form.razaoSocial || '';
  const address = form.address || form.enderecoFiscal || '';
  const regime = form.taxRegime || form.regimeTributario || '';
  const ie = form.stateRegistration || form.inscricaoEstadual || '';
  const series = form.series || form.serie || '';
  const nextNum = form.nextNumber ?? form.proximoNumero ?? 1;

  async function save() {
    try {
      await api.saveFiscalConfig({
        storeId: store.id,
        cnpj: doc,
        razaoSocial: legal,
        enderecoFiscal: address,
        regimeTributario: regime,
        inscricaoEstadual: ie,
        serie: series,
        proximoNumero: Number(nextNum) || 1,
      });
      flash('Dados fiscais salvos!');
      setOpen(false);
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível salvar os dados fiscais.');
    }
  }

  return (
    <div className="card">
      <h2>🧾 Dados fiscais</h2>
      <p className="sub">Usados para emitir NF-e / NFC-e nas suas vendas.</p>
      {doc || legal ? (
        <div style={{ fontSize: 14.5, lineHeight: 1.9 }}>
          <div><strong>CNPJ/CPF:</strong> {doc || '—'}</div>
          <div><strong>Razão social:</strong> {legal || '—'}</div>
          <div><strong>Endereço fiscal:</strong> {address || '—'}</div>
          <div><strong>Regime tributário:</strong> {regime || '—'}</div>
          <div><strong>Inscrição estadual:</strong> {ie || '—'}</div>
          <div><strong>Série:</strong> {series || '—'} · <strong>Próximo nº:</strong> {nextNum}</div>
        </div>
      ) : (
        <p className="empty">Nenhum dado fiscal cadastrado ainda.</p>
      )}
      <button className="btn btn-ghost" style={{ marginTop: 12 }} onClick={() => setOpen(!open)}>
        {open ? 'Fechar edição' : 'Editar dados fiscais'}
      </button>
      {open && (
        <div style={{ marginTop: 14 }}>
          <Field label="CNPJ / CPF">
            <input value={doc} onChange={(e) => setForm({ ...form, document: e.target.value, cnpj: e.target.value })} />
          </Field>
          <Field label="Razão social">
            <input value={legal} onChange={(e) => setForm({ ...form, legalName: e.target.value, razaoSocial: e.target.value })} />
          </Field>
          <Field label="Endereço fiscal">
            <input value={address} onChange={(e) => setForm({ ...form, address: e.target.value, enderecoFiscal: e.target.value })} />
          </Field>
          <div className="field-row">
            <Field label="Regime tributário">
              <select value={regime} onChange={(e) => setForm({ ...form, taxRegime: e.target.value, regimeTributario: e.target.value })}>
                <option value="">Selecione…</option>
                <option value="Simples Nacional">Simples Nacional</option>
                <option value="MEI">MEI</option>
                <option value="Lucro Presumido">Lucro Presumido</option>
                <option value="Lucro Real">Lucro Real</option>
              </select>
            </Field>
            <Field label="Inscrição estadual">
              <input value={ie} onChange={(e) => setForm({ ...form, stateRegistration: e.target.value, inscricaoEstadual: e.target.value })} />
            </Field>
          </div>
          <div className="field-row">
            <Field label="Série">
              <input value={series} onChange={(e) => setForm({ ...form, series: e.target.value, serie: e.target.value })} placeholder="Ex.: 1" />
            </Field>
            <Field label="Próximo número">
              <input type="number" min={1} value={nextNum} onChange={(e) => setForm({ ...form, nextNumber: Number(e.target.value), proximoNumero: Number(e.target.value) })} />
            </Field>
          </div>
          <button className="btn btn-primary" onClick={save}>Salvar dados fiscais</button>
        </div>
      )}
    </div>
  );
}

// ---------------- Painel ----------------

function PainelTab({
  totals,
  sales,
  products,
  store,
}: {
  totals: { revenue: number; salesCount: number; productsCount: number; lowStock: number };
  sales: Sale[];
  products: Product[];
  store: Store;
}) {
  const recent = [...sales].slice(-8).reverse();
  const top = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; total: number }>();
    for (const s of sales) {
      const name = saleName(s);
      const cur = map.get(name) || { name, qty: 0, total: 0 };
      cur.qty += s.quantity;
      cur.total += saleTotal(s);
      map.set(name, cur);
    }
    return [...map.values()].sort((a, b) => b.total - a.total).slice(0, 5);
  }, [sales]);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Painel da {store.name}</h1>
          <p>Resumo da sua loja em tempo real.</p>
        </div>
      </div>
      <div className="kpi-row">
        <div className="kpi green">
          <div className="k-label">Faturamento</div>
          <div className="k-value">{formatBRL(totals.revenue)}</div>
          <div className="k-sub">{totals.salesCount} venda(s) registrada(s)</div>
        </div>
        <div className="kpi pink">
          <div className="k-label">Vendas</div>
          <div className="k-value">{totals.salesCount}</div>
          <div className="k-sub">Ticket médio: {totals.salesCount ? formatBRL(Math.round(totals.revenue / totals.salesCount)) : '—'}</div>
        </div>
        <div className="kpi">
          <div className="k-label">Produtos</div>
          <div className="k-value">{totals.productsCount}</div>
          <div className="k-sub">cadastrados na loja</div>
        </div>
        <div className="kpi amber">
          <div className="k-label">Estoque baixo</div>
          <div className="k-value">{totals.lowStock}</div>
          <div className="k-sub">produto(s) precisam de reposição</div>
        </div>
      </div>
      <div className="grid2">
        <div className="card">
          <h2>🕐 Últimas vendas</h2>
          {recent.length === 0 ? (
            <p className="empty">Nenhuma venda registrada ainda.</p>
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Produto</th><th>Qtd.</th><th>Total</th></tr>
                </thead>
                <tbody>
                  {recent.map((s) => (
                    <tr key={String(s.id)}>
                      <td>{saleName(s)}</td>
                      <td>{s.quantity}</td>
                      <td><strong>{formatBRL(saleTotal(s))}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card">
          <h2>🏆 Mais vendidos</h2>
          {top.length === 0 ? (
            <p className="empty">Sem vendas para ranquear ainda.</p>
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Produto</th><th>Qtd.</th><th>Total</th></tr>
                </thead>
                <tbody>
                  {top.map((t) => (
                    <tr key={t.name}>
                      <td>{t.name}</td>
                      <td>{t.qty}</td>
                      <td><strong>{formatBRL(t.total)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totals.lowStock > 0 && (
            <p style={{ marginTop: 14 }}>
              <span className="badge badge-amber">⚠️ {totals.lowStock} produto(s) com estoque baixo</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------- Vendas ----------------

function VendasTab({
  store,
  products,
  sales,
  onRefresh,
  flash,
  setError,
  onGoTab,
}: {
  store: Store;
  products: Product[];
  sales: Sale[];
  onRefresh: () => void;
  flash: (m: string) => void;
  setError: (m: string) => void;
  onGoTab: (t: ClientTab) => void;
}) {
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);

  const selected = products.find((p) => String(p.id) === productId);
  const totalRevenue = sales.reduce((a, s) => a + saleTotal(s), 0);

  async function registerSale() {
    if (!productId) {
      setError('Escolha um produto para registrar a venda.');
      return;
    }
    if (quantity < 1) {
      setError('A quantidade precisa ser ao menos 1.');
      return;
    }
    setBusy(true);
    try {
      await api.createSale({ storeId: store.id, productId, quantity });
      flash('Venda registrada com sucesso! 🎉');
      setProductId('');
      setQuantity(1);
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível registrar a venda.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Vendas</h1>
          <p>Registre cada venda e acompanhe o faturamento.</p>
        </div>
        <span className="badge badge-green">Total: {formatBRL(totalRevenue)}</span>
      </div>

      <div className="card">
        <h2>➕ Registrar venda</h2>
        {products.length === 0 ? (
          <p className="empty">
            Você ainda não tem produtos. <button className="btn btn-pink btn-sm" onClick={() => onGoTab('produtos')}>Cadastrar produto</button>
          </p>
        ) : (
          <>
            <div className="field-row">
              <Field label="Produto">
                <select value={productId} onChange={(e) => setProductId(e.target.value)}>
                  <option value="">Selecione o produto…</option>
                  {products.map((p) => (
                    <option key={String(p.id)} value={String(p.id)}>
                      {p.name} — {formatBRL(p.priceCents)} · estoque: {p.stock}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Quantidade">
                <input type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} />
              </Field>
            </div>
            {selected && (
              <p style={{ fontSize: 15 }}>
                Total da venda: <strong style={{ fontSize: 19 }}>{formatBRL(selected.priceCents * quantity)}</strong>
                {selected.stock < quantity && <span className="low-stock"> · ⚠️ estoque insuficiente ({selected.stock} disponível)</span>}
              </p>
            )}
            <button className="btn btn-primary" onClick={registerSale} disabled={busy}>
              {busy ? 'Registrando…' : 'Registrar venda'}
            </button>
          </>
        )}
      </div>

      <div className="card">
        <h2>📋 Histórico de vendas</h2>
        {sales.length === 0 ? (
          <p className="empty">Nenhuma venda registrada ainda.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr><th>Produto</th><th>Qtd.</th><th>Unitário</th><th>Total</th><th></th></tr>
              </thead>
              <tbody>
                {[...sales].reverse().map((s) => (
                  <tr key={String(s.id)}>
                    <td>{saleName(s)}</td>
                    <td>{s.quantity}</td>
                    <td>{s.unitPriceCents ? formatBRL(s.unitPriceCents) : '—'}</td>
                    <td><strong>{formatBRL(saleTotal(s))}</strong></td>
                    <td>
                      <button className="btn btn-ghost btn-sm" onClick={() => onGoTab('notas')}>
                        🧾 Emitir nota
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- Produtos ----------------

interface ProductForm {
  name: string;
  price: string;
  cost: string;
  stock: string;
  lowStockThreshold: string;
  category: string;
  color: string;
  size: string;
  sku: string;
  description: string;
}

const EMPTY_FORM: ProductForm = {
  name: '',
  price: '',
  cost: '',
  stock: '',
  lowStockThreshold: '5',
  category: '',
  color: '',
  size: '',
  sku: '',
  description: '',
};

function ProdutosTab({
  store,
  products,
  categories,
  onRefresh,
  flash,
  setError,
}: {
  store: Store;
  products: Product[];
  categories: Category[];
  onRefresh: () => void;
  flash: (m: string) => void;
  setError: (m: string) => void;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductForm>(EMPTY_FORM);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [busy, setBusy] = useState(false);

  const priceC = parseBRLToCents(form.price);
  const costC = parseBRLToCents(form.cost);
  const margin = costC > 0 && priceC > 0 ? marginPct(priceC, costC) : 0;
  const profit = priceC - costC;

  const filtered = filterCat ? products.filter((p) => p.category === filterCat) : products;
  const catsInUse = [...new Set(products.map((p) => p.category).filter(Boolean))] as string[];

  function openNew() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setImageFile(null);
    setImagePreview('');
    setFormOpen(true);
  }

  function openEdit(p: Product) {
    setEditing(p);
    setForm({
      name: p.name,
      price: centsToBRLInput(p.priceCents),
      cost: p.costCents ? centsToBRLInput(p.costCents) : '',
      stock: String(p.stock),
      lowStockThreshold: String(p.lowStockThreshold ?? 5),
      category: p.category || '',
      color: p.color || '',
      size: p.size || '',
      sku: p.sku || '',
      description: p.description || '',
    });
    setImageFile(null);
    setImagePreview(p.imageUrl || p.image || '');
    setFormOpen(true);
  }

  async function saveProduct() {
    if (!form.name.trim()) {
      setError('Informe o nome do produto.');
      return;
    }
    if (priceC <= 0) {
      setError('Informe um preço de venda válido.');
      return;
    }
    if (form.sku && form.sku.length > 60) {
      setError('O SKU pode ter no máximo 60 caracteres.');
      return;
    }
    setBusy(true);
    try {
      let imageBase64: string | undefined;
      let imageExt: string | undefined;
      if (imageFile) {
        const up = await prepareImageForUpload(imageFile);
        imageBase64 = up.base64;
        imageExt = up.ext;
      }
      const payload = {
        storeId: store.id,
        name: form.name.trim(),
        priceCents: priceC,
        costCents: costC || undefined,
        stock: Number(form.stock) || 0,
        lowStockThreshold: Number(form.lowStockThreshold) || 5,
        category: form.category || undefined,
        color: form.color || undefined,
        size: form.size || undefined,
        sku: form.sku || undefined,
        description: form.description || undefined,
        imageBase64,
        imageExt,
      };
      if (editing) {
        await api.updateProduct({ id: editing.id, ...payload });
        flash('Produto atualizado!');
      } else {
        await api.createProduct(payload);
        flash('Produto cadastrado!');
      }
      setFormOpen(false);
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível salvar o produto.');
    } finally {
      setBusy(false);
    }
  }

  async function removeProduct(p: Product) {
    if (!window.confirm(`Excluir o produto "${p.name}"?`)) return;
    try {
      await api.deleteProduct({ id: p.id });
      flash('Produto excluído.');
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível excluir o produto.');
    }
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Produtos</h1>
          <p>Cadastro estilo Bling: foto, preço, custo, margem, estoque e variações.</p>
        </div>
        <button className="btn btn-pink" onClick={openNew}>➕ Novo produto</button>
      </div>

      <div className="row">
        <label style={{ fontWeight: 700, fontSize: 14 }}>Filtrar por categoria:</label>
        <select
          value={filterCat}
          onChange={(e) => setFilterCat(e.target.value)}
          style={{ padding: '10px 12px', border: '1.5px solid var(--line)', borderRadius: 11 }}
        >
          <option value="">Todas as categorias</option>
          {catsInUse.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
          {categories.map((c) => (
            <option key={String(c.id)} value={c.name}>{c.name}</option>
          ))}
        </select>
        <span style={{ color: '#66756d', fontSize: 14 }}>{filtered.length} produto(s)</span>
      </div>

      {filtered.length === 0 ? (
        <div className="card"><p className="empty">Nenhum produto por aqui ainda. Clique em “Novo produto” para cadastrar o primeiro.</p></div>
      ) : (
        <div className="product-grid">
          {filtered.map((p) => {
            const low = p.stock <= (p.lowStockThreshold ?? 5);
            return (
              <div className="product-card" key={String(p.id)}>
                <div className="p-img">
                  {p.imageUrl || p.image ? (
                    <img src={p.imageUrl || p.image} alt={p.name} />
                  ) : (
                    <span style={{ fontSize: 44 }}>🛍️</span>
                  )}
                </div>
                <div className="p-body">
                  <div className="p-name">{p.name}</div>
                  <div className="p-price">{formatBRL(p.priceCents)}</div>
                  <div className="p-meta">
                    {p.costCents ? `Custo: ${formatBRL(p.costCents)} · Margem: ${marginPct(p.priceCents, p.costCents).toFixed(0)}%` : 'Sem custo cadastrado'}
                  </div>
                  <div className="p-meta">
                    Estoque: <strong className={low ? 'low-stock' : ''}>{p.stock}{low ? ' ⚠️ baixo' : ''}</strong>
                    {p.category ? ` · ${p.category}` : ''}
                  </div>
                  <div className="p-meta">
                    {[p.color, p.size, p.sku ? `SKU ${p.sku}` : ''].filter(Boolean).join(' · ')}
                  </div>
                  {p.description && <div className="p-meta">{p.description}</div>}
                  <div className="row" style={{ marginTop: 'auto', paddingTop: 8 }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => openEdit(p)}>Editar</button>
                    <button className="btn btn-danger btn-sm" onClick={() => void removeProduct(p)}>Excluir</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {formOpen && (
        <Modal title={editing ? `Editar: ${editing.name}` : 'Novo produto'} onClose={() => setFormOpen(false)}>
          <div className="field-row">
            <Field label="Foto do produto">
              <div className="row">
                {imagePreview && <img src={imagePreview} alt="Prévia" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 12 }} />}
                <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                  📷 Escolher foto
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setImageFile(f);
                        setImagePreview(URL.createObjectURL(f));
                      }
                    }}
                  />
                </label>
              </div>
            </Field>
            <Field label="Nome *">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Vestido floral" />
            </Field>
          </div>
          <div className="field-row">
            <Field label="Preço de venda (R$) *">
              <input value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} inputMode="decimal" placeholder="0,00" />
            </Field>
            <Field label="Preço de custo (R$)">
              <input value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} inputMode="decimal" placeholder="0,00" />
            </Field>
          </div>
          {costC > 0 && priceC > 0 && (
            <div className="ok-box">
              Margem: <strong>{margin.toFixed(1)}%</strong> · Lucro por peça: <strong>{formatBRL(profit)}</strong>
            </div>
          )}
          <div className="field-row3">
            <Field label="Estoque">
              <input type="number" min={0} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
            </Field>
            <Field label="Alerta de estoque baixo">
              <input type="number" min={0} value={form.lowStockThreshold} onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })} />
            </Field>
            <Field label="SKU (opcional, máx. 60)">
              <input value={form.sku} maxLength={60} onChange={(e) => setForm({ ...form, sku: e.target.value })} placeholder="Ex.: VES-FLO-P" />
            </Field>
          </div>
          <div className="field-row3">
            <Field label="Categoria">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="">Sem categoria</option>
                {categories.map((c) => (
                  <option key={String(c.id)} value={c.name}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Cor">
              <input value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} placeholder="Ex.: Rosa" />
            </Field>
            <Field label="Tamanho">
              <input value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} placeholder="Ex.: M" />
            </Field>
          </div>
          <Field label="Descrição">
            <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Descreva o produto para o catálogo…" />
          </Field>
          <div className="row">
            <button className="btn btn-primary" onClick={saveProduct} disabled={busy}>
              {busy ? 'Salvando…' : editing ? 'Salvar alterações' : 'Cadastrar produto'}
            </button>
            <button className="btn btn-ghost" onClick={() => setFormOpen(false)}>Cancelar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------- Catálogo ----------------

function CatalogoTab({ store, products }: { store: Store; products: Product[] }) {
  const inStock = products.filter((p) => p.stock > 0);
  const wa = (store.whatsapp || '').replace(/\D/g, '');

  function buyLink(p: Product): string {
    const msg = encodeURIComponent(`Olá! Quero comprar: ${p.name} — ${formatBRL(p.priceCents)}`);
    return wa ? `https://wa.me/${wa}?text=${msg}` : '';
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Catálogo da {store.name}</h1>
          <p>Vitrine automática com os produtos em estoque — é assim que seus clientes veem sua loja.</p>
        </div>
        {store.instagram && <span className="badge badge-pink">{store.instagram}</span>}
      </div>

      <div className="card" style={{ textAlign: 'center', background: 'linear-gradient(135deg, var(--green-soft), var(--pink-soft))' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}>
          {store.logoUrl || store.logo ? (
            <img src={store.logoUrl || store.logo} alt="Logo" style={{ width: 72, height: 72, borderRadius: 18, objectFit: 'cover' }} />
          ) : (
            <Logo size={64} />
          )}
        </div>
        <h2 style={{ fontSize: 24, margin: 0 }}>{store.name}</h2>
        <p className="sub" style={{ margin: '6px 0 0' }}>
          {store.announcement || 'Bem-vindo(a) à nossa loja! Peça pelo WhatsApp.'}
        </p>
      </div>

      {inStock.length === 0 ? (
        <div className="card"><p className="empty">Nenhum produto em estoque para exibir no catálogo.</p></div>
      ) : (
        <div className="product-grid">
          {inStock.map((p) => (
            <div className="product-card" key={String(p.id)}>
              <div className="p-img">
                {p.imageUrl || p.image ? <img src={p.imageUrl || p.image} alt={p.name} /> : <span style={{ fontSize: 44 }}>🛍️</span>}
              </div>
              <div className="p-body">
                <div className="p-name">{p.name}</div>
                <div className="p-price">{formatBRL(p.priceCents)}</div>
                {p.description && <div className="p-meta">{p.description}</div>}
                <div className="p-meta">{[p.color, p.size, p.category].filter(Boolean).join(' · ')}</div>
                {wa ? (
                  <a className="btn btn-primary btn-sm" style={{ textDecoration: 'none', textAlign: 'center', marginTop: 'auto' }} href={buyLink(p)} target="_blank" rel="noreferrer">
                    💬 Comprar no WhatsApp
                  </a>
                ) : (
                  <span className="badge badge-gray" style={{ marginTop: 'auto' }}>Cadastre o WhatsApp da loja para vender</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Notas ----------------

function NotasTab({
  store,
  invoices,
  sales,
  fiscal,
  onRefresh,
  flash,
  setError,
}: {
  store: Store;
  invoices: Invoice[];
  sales: Sale[];
  fiscal: FiscalConfig | null;
  onRefresh: () => void;
  flash: (m: string) => void;
  setError: (m: string) => void;
}) {
  const [detail, setDetail] = useState<Invoice | null>(null);
  const [emitSale, setEmitSale] = useState<Sale | null>(null);
  const [avulsaOpen, setAvulsaOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerDocument, setCustomerDocument] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  async function emitForSale(sale: Sale) {
    setBusy(true);
    try {
      await api.createInvoice({
        storeId: store.id,
        saleId: sale.id,
        customerName: customerName || undefined,
        amountCents: saleTotal(sale),
        items: [{ name: saleName(sale), quantity: sale.quantity, totalCents: saleTotal(sale) }],
      });
      flash('Nota fiscal emitida!');
      setEmitSale(null);
      setCustomerName('');
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível emitir a nota.');
    } finally {
      setBusy(false);
    }
  }

  async function createAvulsa() {
    const cents = parseBRLToCents(amount);
    if (!customerName.trim() || cents <= 0) {
      setError('Informe o nome do cliente e um valor válido para a nota avulsa.');
      return;
    }
    setBusy(true);
    try {
      await api.createInvoice({
        storeId: store.id,
        customerName: customerName.trim(),
        customerDocument: customerDocument || undefined,
        amountCents: cents,
        items: [{ name: 'Nota avulsa', quantity: 1, totalCents: cents }],
      });
      flash('Nota avulsa criada!');
      setAvulsaOpen(false);
      setCustomerName('');
      setCustomerDocument('');
      setAmount('');
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível criar a nota avulsa.');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(inv: Invoice) {
    if (!window.confirm(`Cancelar a nota ${inv.number ?? inv.id}?`)) return;
    try {
      await api.cancelInvoice({ id: inv.id });
      flash('Nota cancelada.');
      setDetail(null);
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível cancelar a nota.');
    }
  }

  const invAmount = (inv: Invoice) => inv.amountCents ?? inv.totalCents ?? 0;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Notas fiscais</h1>
          <p>NF-e e NFC-e das suas vendas, com detalhe estilo DANFE.</p>
        </div>
        <button className="btn btn-pink" onClick={() => setAvulsaOpen(true)}>➕ Criar nota avulsa</button>
      </div>

      <FiscalCard store={store} fiscal={fiscal} onRefresh={onRefresh} flash={flash} setError={setError} />

      <div className="card">
        <h2>🧾 Emitir nota de uma venda</h2>
        {sales.length === 0 ? (
          <p className="empty">Nenhuma venda registrada ainda.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Produto</th><th>Qtd.</th><th>Total</th><th></th></tr></thead>
              <tbody>
                {[...sales].reverse().slice(0, 10).map((s) => (
                  <tr key={String(s.id)}>
                    <td>{saleName(s)}</td>
                    <td>{s.quantity}</td>
                    <td>{formatBRL(saleTotal(s))}</td>
                    <td>
                      <button className="btn btn-primary btn-sm" onClick={() => { setEmitSale(s); setCustomerName(''); }}>
                        🧾 Emitir nota fiscal
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>📋 Notas emitidas</h2>
        {invoices.length === 0 ? (
          <p className="empty">Nenhuma nota emitida ainda.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Nº</th><th>Cliente</th><th>Valor</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {[...invoices].reverse().map((inv) => (
                  <tr key={String(inv.id)}>
                    <td>{inv.number ?? inv.id}</td>
                    <td>{inv.customerName || '—'}</td>
                    <td><strong>{formatBRL(invAmount(inv))}</strong></td>
                    <td>
                      {inv.status === 'cancelled' || inv.status === 'cancelada' ? (
                        <span className="badge badge-red">Cancelada</span>
                      ) : (
                        <span className="badge badge-green">{inv.status || 'Emitida'}</span>
                      )}
                    </td>
                    <td className="row">
                      <button className="btn btn-ghost btn-sm" onClick={() => setDetail(inv)}>Ver DANFE</button>
                      {inv.status !== 'cancelled' && inv.status !== 'cancelada' && (
                        <button className="btn btn-danger btn-sm" onClick={() => void cancel(inv)}>Cancelar</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {emitSale && (
        <Modal title={`Emitir nota — ${saleName(emitSale)}`} onClose={() => setEmitSale(null)}>
          <Field label="Nome do cliente (opcional)">
            <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Nome do cliente" />
          </Field>
          <p>Valor da nota: <strong>{formatBRL(saleTotal(emitSale))}</strong></p>
          <button className="btn btn-primary" onClick={() => void emitForSale(emitSale)} disabled={busy}>
            {busy ? 'Emitindo…' : 'Emitir nota fiscal'}
          </button>
        </Modal>
      )}

      {avulsaOpen && (
        <Modal title="Criar nota avulsa" onClose={() => setAvulsaOpen(false)}>
          <Field label="Nome do cliente *">
            <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Nome do cliente" />
          </Field>
          <Field label="CPF / CNPJ do cliente">
            <input value={customerDocument} onChange={(e) => setCustomerDocument(e.target.value)} placeholder="Opcional" />
          </Field>
          <Field label="Valor (R$) *">
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0,00" />
          </Field>
          <button className="btn btn-primary" onClick={createAvulsa} disabled={busy}>
            {busy ? 'Criando…' : 'Criar nota avulsa'}
          </button>
        </Modal>
      )}

      {detail && (
        <Modal title="DANFE simplificado" onClose={() => setDetail(null)}>
          <div className="danfe">
            <div className="danfe-head">
              <div>
                <h4>{store.name}</h4>
                <div>{fiscal?.legalName || fiscal?.razaoSocial || store.ownerName || ''}</div>
                <div>CNPJ/CPF: {fiscal?.document || fiscal?.cnpj || fiscal?.cpf || '—'}</div>
                <div>{fiscal?.address || fiscal?.enderecoFiscal || ''}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <strong>{detail.type || 'NF-e'}</strong>
                <div>Nº {detail.number ?? detail.id}</div>
                <div>Série: {fiscal?.series || fiscal?.serie || '—'}</div>
              </div>
            </div>
            <div><strong>Destinatário:</strong> {detail.customerName || 'Consumidor final'}</div>
            <div><strong>Documento:</strong> {detail.customerDocument || '—'}</div>
            <table>
              <thead><tr><th>Item</th><th>Qtd.</th><th>Valor</th></tr></thead>
              <tbody>
                {(detail.items || [{ name: detail.customerName ? 'Venda' : 'Itens da nota', quantity: 1, totalCents: invAmount(detail) }]).map((it: any, i: number) => (
                  <tr key={i}>
                    <td>{it.name || it.description || 'Item'}</td>
                    <td>{it.quantity ?? 1}</td>
                    <td>{formatBRL(it.totalCents ?? it.amountCents ?? invAmount(detail))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ textAlign: 'right', fontSize: 17 }}>
              <strong>Total: {formatBRL(invAmount(detail))}</strong>
            </div>
            <div style={{ marginTop: 10, color: '#66756d', fontSize: 13 }}>
              Status: {detail.status || 'Emitida'} · {detail.createdAt ? new Date(detail.createdAt).toLocaleString('pt-BR') : ''}
            </div>
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn btn-ghost" onClick={() => window.print()}>🖨️ Imprimir</button>
            {detail.status !== 'cancelled' && detail.status !== 'cancelada' && (
              <button className="btn btn-danger" onClick={() => void cancel(detail)}>Cancelar nota</button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------- Cobranças ----------------

function CobrancasTab({
  store,
  links,
  onRefresh,
  flash,
  setError,
}: {
  store: Store;
  links: PaymentLink[];
  onRefresh: () => void;
  flash: (m: string) => void;
  setError: (m: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('pix');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  async function create() {
    const cents = parseBRLToCents(amount);
    if (!title.trim() || cents <= 0) {
      setError('Informe o título e um valor válido para a cobrança.');
      return;
    }
    setBusy(true);
    try {
      await api.createPaymentLink({ storeId: store.id, title: title.trim(), amountCents: cents, method });
      flash('Cobrança criada!');
      setTitle('');
      setAmount('');
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível criar a cobrança.');
    } finally {
      setBusy(false);
    }
  }

  async function removeLink(l: PaymentLink) {
    if (!window.confirm(`Excluir a cobrança "${l.title}"?`)) return;
    try {
      await api.deletePaymentLink({ id: l.id });
      flash('Cobrança excluída.');
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível excluir a cobrança.');
    }
  }

  function whatsappMessage(l: PaymentLink): string {
    const parts = [
      `Olá! Aqui é a ${store.name}. 💚`,
      `Cobrança: ${l.title}`,
      `Valor: ${formatBRL(l.amountCents)}`,
    ];
    if (l.method === 'pix' && store.pixKey) parts.push(`Pague via Pix com a chave: ${store.pixKey}`);
    if (l.method === 'card' && store.cardLink) parts.push(`Pague no cartão aqui: ${store.cardLink}`);
    if (l.method === 'pix' && !store.pixKey) parts.push('Cadastre sua chave Pix em Home → Contas de recebimento.');
    if (l.method === 'card' && !store.cardLink) parts.push('Cadastre seu link de pagamento por cartão em Home → Contas de recebimento.');
    return parts.join('\n');
  }

  function sendWhatsApp(l: PaymentLink) {
    const digits = phone.replace(/\D/g, '');
    if (!digits) {
      setError('Informe o WhatsApp do cliente (só números, com DDD) para enviar a cobrança.');
      return;
    }
    const url = `https://wa.me/${digits}?text=${encodeURIComponent(whatsappMessage(l))}`;
    window.open(url, '_blank');
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Cobranças</h1>
          <p>Crie cobranças e envie pelo WhatsApp com sua chave Pix ou link de cartão.</p>
        </div>
      </div>

      <div className="card">
        <h2>➕ Nova cobrança</h2>
        <div className="field-row">
          <Field label="Título">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Parcela 1 — Vestido floral" />
          </Field>
          <Field label="Valor (R$)">
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0,00" />
          </Field>
        </div>
        <div className="field-row">
          <Field label="Método">
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="pix">Pix</option>
              <option value="card">Cartão</option>
            </select>
          </Field>
          <Field label="WhatsApp do cliente (para enviar)">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Ex.: 55999999999" />
          </Field>
        </div>
        <p className="hint">
          {method === 'pix'
            ? store.pixKey ? `Chave Pix da loja: ${store.pixKey}` : '⚠️ Cadastre sua chave Pix em Home → Contas de recebimento.'
            : store.cardLink ? `Link de cartão da loja: ${store.cardLink}` : '⚠️ Cadastre seu link de pagamento por cartão em Home → Contas de recebimento.'}
        </p>
        <button className="btn btn-primary" onClick={create} disabled={busy}>
          {busy ? 'Criando…' : 'Criar cobrança'}
        </button>
      </div>

      <div className="card">
        <h2>📋 Cobranças criadas</h2>
        {links.length === 0 ? (
          <p className="empty">Nenhuma cobrança criada ainda.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Título</th><th>Valor</th><th>Método</th><th></th></tr></thead>
              <tbody>
                {[...links].reverse().map((l) => (
                  <tr key={String(l.id)}>
                    <td>{l.title}</td>
                    <td><strong>{formatBRL(l.amountCents)}</strong></td>
                    <td>{l.method === 'pix' ? 'Pix' : 'Cartão'}</td>
                    <td className="row">
                      <button className="btn btn-primary btn-sm" onClick={() => sendWhatsApp(l)}>
                        💬 Enviar no WhatsApp
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(whatsappMessage(l)).then(() => flash('Mensagem copiada!')); }}>
                        Copiar texto
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => void removeLink(l)}>Excluir</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- Planos ----------------

function PlanosTab({
  store,
  plans,
  payments,
  fintech,
  trialActive,
  trialMs,
  onRefresh,
  onStoresChanged,
  flash,
  setError,
}: {
  store: Store;
  plans: Plan[];
  payments: Payment[];
  fintech: Fintech | null;
  trialActive: boolean;
  trialMs: number | null;
  onRefresh: () => void;
  onStoresChanged: () => void;
  flash: (m: string) => void;
  setError: (m: string) => void;
}) {
  const [cycle, setCycle] = useState<'monthly' | 'quarterly' | 'annual'>('monthly');
  const [paying, setPaying] = useState<Plan | null>(null);
  const [method, setMethod] = useState('pix');
  const [busy, setBusy] = useState(false);
  const [trialBusy, setTrialBusy] = useState(false);

  function priceOf(p: Plan): number {
    if (cycle === 'quarterly') return p.quarterlyCents ?? p.quarterly ?? Math.round((p.monthlyCents ?? 0) * 3 * 0.9);
    if (cycle === 'annual') return p.annualCents ?? p.annual ?? Math.round((p.monthlyCents ?? 0) * 12 * 0.8);
    return p.monthlyCents ?? p.priceCents ?? p.monthly ?? 0;
  }

  function cycleLabel(): string {
    return cycle === 'monthly' ? 'por mês' : cycle === 'quarterly' ? 'por trimestre' : 'por ano';
  }

  async function startTrial() {
    setTrialBusy(true);
    try {
      await api.startTrial({ storeId: store.id });
      flash('Teste de 10 minutos iniciado! Aproveite o painel completo. ⏱️');
      onStoresChanged();
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível iniciar o teste.');
    } finally {
      setTrialBusy(false);
    }
  }

  async function confirmPayment() {
    if (!paying) return;
    setBusy(true);
    try {
      await api.createPayment({ storeId: store.id, planId: paying.id, method });
      flash('Pagamento registrado! Aguarde a liberação da administradora.');
      setPaying(null);
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível registrar o pagamento.');
    } finally {
      setBusy(false);
    }
  }

  const pending = payments.filter((p) => p.status === 'aguardando_provedor' || p.status === 'pending' || p.status === 'aguardando');

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Planos VendeMais</h1>
          <p>Escolha o plano ideal para a sua loja.</p>
        </div>
      </div>

      <div className="card" style={{ background: 'linear-gradient(135deg, var(--green-soft), var(--pink-soft))' }}>
        <h2>⏱️ Teste grátis de 10 minutos</h2>
        {trialActive && trialMs !== null ? (
          <p style={{ fontSize: 17 }}>
            Seu teste está ativo! Tempo restante: <strong style={{ fontSize: 22 }}>{fmtCountdown(trialMs)}</strong>
            <br />
            <span style={{ color: '#66756d', fontSize: 14 }}>Quando o tempo acabar, o painel bloqueia até a ativação de um plano.</span>
          </p>
        ) : store.trialEndsAt ? (
          <p>Seu teste de 10 minutos já foi usado. Ative um plano para continuar.</p>
        ) : (
          <>
            <p className="sub">Use o painel completo por 10 minutos, sem compromisso e sem cartão.</p>
            <button className="btn btn-pink" onClick={startTrial} disabled={trialBusy}>
              {trialBusy ? 'Iniciando…' : '🚀 Começar meu teste de 10 minutos'}
            </button>
          </>
        )}
      </div>

      <div className="row" style={{ justifyContent: 'center' }}>
        {(['monthly', 'quarterly', 'annual'] as const).map((c) => (
          <button key={c} className={`btn ${cycle === c ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setCycle(c)}>
            {c === 'monthly' ? 'Mensal' : c === 'quarterly' ? 'Trimestral (−10%)' : 'Anual (−20%)'}
          </button>
        ))}
      </div>

      <div className="grid2">
        {plans.map((p, i) => (
          <div className={`plan-card ${i === 1 ? 'featured' : ''}`} key={String(p.id)}>
            {i === 1 && <span className="plan-tag">Mais escolhido</span>}
            <h3 style={{ fontSize: 20, margin: 0 }}>{p.name}</h3>
            <div className="plan-price">
              {formatBRL(priceOf(p))} <small>{cycleLabel()}</small>
            </div>
            <ul>
              <li>{p.maxStores ?? p.stores ?? (i === 0 ? 1 : 3)} loja(s) por conta</li>
              <li>Produtos, vendas e estoque ilimitados</li>
              <li>Catálogo online automático</li>
              <li>Notas fiscais (NF-e / NFC-e)</li>
              <li>Cobranças via WhatsApp</li>
              <li>Suporte da Ludimila Agency</li>
            </ul>
            <button className="btn btn-primary btn-block" onClick={() => setPaying(p)}>
              Assinar {p.name}
            </button>
          </div>
        ))}
      </div>

      {pending.length > 0 && (
        <div className="card">
          <h2>⏳ Pagamentos aguardando liberação</h2>
          {pending.map((p) => (
            <p key={String(p.id)}>
              <span className="badge badge-amber">aguardando_provedor</span>{' '}
              {p.planName || 'Plano'} — {formatBRL(p.amountCents ?? 0)} · {p.method || ''}
            </p>
          ))}
          <p className="sub">A administradora libera o acesso assim que confirmar o recebimento.</p>
        </div>
      )}

      {paying && (
        <Modal title={`Assinar ${paying.name}`} onClose={() => setPaying(null)}>
          <p>
            Plano: <strong>{paying.name}</strong> · {cycleLabel()} ·{' '}
            <strong style={{ fontSize: 18 }}>{formatBRL(priceOf(paying))}</strong>
          </p>
          <Field label="Método de pagamento">
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="pix">Pix</option>
              <option value="card">Cartão</option>
            </select>
          </Field>
          <div className="calc-result" style={{ marginBottom: 14 }}>
            <h3 style={{ margin: '0 0 8px' }}>💚 Pague para a administradora</h3>
            {method === 'pix' ? (
              <p style={{ margin: 0 }}>
                Chave Pix da ADM:{' '}
                <strong className="mono">{fintech?.pixKey || 'ainda não cadastrada pela ADM'}</strong>
              </p>
            ) : (
              <p style={{ margin: 0 }}>
                Link de pagamento por cartão:{' '}
                {fintech?.paymentLink ? (
                  <a href={fintech.paymentLink} target="_blank" rel="noreferrer">{fintech.paymentLink}</a>
                ) : (
                  <strong>ainda não cadastrado pela ADM</strong>
                )}
              </p>
            )}
            <p style={{ margin: '8px 0 0', fontSize: 13.5, color: '#66756d' }}>
              Depois de pagar, confirme abaixo. A administradora libera seu acesso manualmente.
            </p>
          </div>
          <div className="row">
            <button className="btn btn-primary" onClick={confirmPayment} disabled={busy}>
              {busy ? 'Registrando…' : 'Já paguei — confirmar pagamento'}
            </button>
            <button className="btn btn-ghost" onClick={() => setPaying(null)}>Cancelar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
