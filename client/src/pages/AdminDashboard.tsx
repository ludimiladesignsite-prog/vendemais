import { useEffect, useState } from 'react';
import { api, formatBRL, type Fintech, type Payment, type Store, type User } from '../api';
import { Field } from '../components/ui';
import ClientDashboard from './ClientDashboard';

export default function AdminDashboard({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => void;
}) {
  const [stores, setStores] = useState<Store[]>([]);
  const [pending, setPending] = useState<Payment[]>([]);
  const [fintech, setFintech] = useState<Fintech>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [viewStore, setViewStore] = useState<Store | null>(null);

  // form: cadastrar loja cliente
  const [newName, setNewName] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const [newEmail, setNewEmail] = useState('');

  // ativação manual por e-mail
  const [actEmail, setActEmail] = useState('');
  const [actDays, setActDays] = useState(30);

  // dias por pagamento pendente
  const [daysByPayment, setDaysByPayment] = useState<Record<string, number>>({});

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 4500);
  }

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const [s, p, f] = await Promise.all([
        api.adminListStores().catch(() => [] as Store[]),
        api.adminListPending().catch(() => [] as Payment[]),
        api.getAdminFintech().catch(() => ({} as Fintech)),
      ]);
      setStores(s);
      setPending(p);
      setFintech(f || {});
    } catch (err: any) {
      setError(err.message || 'Falha ao carregar o painel da administradora.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createClientStore() {
    if (!newName.trim() || !newOwner.trim() || !newEmail.trim()) {
      setError('Para cadastrar uma loja cliente, informe o nome da loja, o nome da lojista e o e-mail (obrigatório).');
      return;
    }
    try {
      await api.createStore({ name: newName.trim(), ownerName: newOwner.trim() });
      // O cadastro da loja via createStore não recebe e-mail no contrato;
      // o e-mail fica registrado no cadastro da cliente.
      flash(`Loja "${newName.trim()}" cadastrada para ${newOwner.trim()} (${newEmail.trim()}).`);
      setNewName('');
      setNewOwner('');
      setNewEmail('');
      refresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível cadastrar a loja.');
    }
  }

  async function activateByEmail() {
    const target = stores.find(
      (s) => (s.ownerEmail || s.email || '').toLowerCase() === actEmail.trim().toLowerCase(),
    );
    if (!target) {
      setError(`Nenhuma loja encontrada com o e-mail ${actEmail.trim()}. Verifique a lista de lojas clientes.`);
      return;
    }
    await activateStore(target, actDays);
  }

  async function activateStore(store: Store, days: number) {
    try {
      await api.adminActivate({ storeId: store.id, days });
      flash(`Acesso liberado para ${store.name} por ${days} dia(s)!`);
      refresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível ativar a loja.');
    }
  }

  async function savePlanDays(store: Store, days: number) {
    try {
      await api.adminSetPlanDays({ storeId: store.id, days });
      flash(`Dias do plano de ${store.name} atualizados para ${days}.`);
      refresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível atualizar os dias do plano.');
    }
  }

  async function releasePayment(p: Payment) {
    try {
      await api.adminReleasePayment({ paymentId: p.id });
      flash('Pagamento liberado! A loja foi ativada.');
      refresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível liberar o pagamento.');
    }
  }

  async function saveFintech() {
    try {
      await api.saveAdminFintech({
        accountName: fintech.accountName || '',
        accountEmail: fintech.accountEmail || '',
        pixKey: fintech.pixKey || '',
        paymentLink: fintech.paymentLink || '',
        accountId: fintech.accountId || '',
      });
      flash('Dados da fintech salvos!');
      refresh();
    } catch (err: any) {
      setError(err.message || 'Não foi possível salvar os dados da fintech.');
    }
  }

  if (viewStore) {
    return (
      <ClientDashboard
        user={user}
        store={viewStore}
        stores={[viewStore]}
        onSelectStore={setViewStore}
        onStoresChanged={refresh}
        onLogout={onLogout}
        adminView
        onExitAdminView={() => setViewStore(null)}
      />
    );
  }

  const totalStores = stores.length;
  const activeStores = stores.filter((s) => s.status === 'active' || s.active || (s.planDaysLeft ?? s.daysLeft ?? 0) > 0).length;

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand-mini">
          <span>
            Vende<em>Mais</em> · ADM
          </span>
        </div>
        <span className="spacer" />
        <span className="user-chip">Administradora · {user.name} ({user.email})</span>
        <button className="btn btn-ghost btn-sm" onClick={onLogout}>Sair</button>
      </header>

      <main className="main">
        <div className="page-head">
          <div>
            <h1>Painel da Administradora</h1>
            <p>Ludimila Agency — lojas clientes, assinaturas e recebimentos.</p>
          </div>
        </div>

        {error && <div className="error-box">{error}</div>}
        {notice && <div className="ok-box">{notice}</div>}
        {loading && <p>Carregando…</p>}

        <div className="kpi-row" style={{ marginBottom: 16 }}>
          <div className="kpi green">
            <div className="k-label">Lojas clientes</div>
            <div className="k-value">{totalStores}</div>
          </div>
          <div className="kpi pink">
            <div className="k-label">Lojas ativas</div>
            <div className="k-value">{activeStores}</div>
          </div>
          <div className="kpi amber">
            <div className="k-label">Aguardando liberação</div>
            <div className="k-value">{pending.length}</div>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <h2>⏳ Assinaturas aguardando liberação</h2>
            <p className="sub">Pagamentos com status “aguardando_provedor” — libere manualmente após confirmar o recebimento.</p>
            {pending.length === 0 ? (
              <p className="empty">Nenhuma assinatura aguardando liberação.</p>
            ) : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead><tr><th>Nome</th><th>E-mail</th><th>Loja</th><th>Plano</th><th>Valor</th><th>Dias de acesso</th><th></th></tr></thead>
                  <tbody>
                    {pending.map((p) => {
                      const key = String(p.id);
                      const days = daysByPayment[key] ?? 30;
                      const store = stores.find((s) => String(s.id) === String(p.storeId));
                      return (
                        <tr key={key}>
                          <td>{store?.ownerName || '—'}</td>
                          <td>{p.userEmail || p.email || store?.ownerEmail || store?.email || '—'}</td>
                          <td>{p.storeName || store?.name || '—'}</td>
                          <td>{p.planName || '—'}</td>
                          <td>{formatBRL(p.amountCents ?? 0)}</td>
                          <td>
                            <input
                              type="number"
                              min={1}
                              value={days}
                              onChange={(e) => setDaysByPayment({ ...daysByPayment, [key]: Number(e.target.value) || 30 })}
                              style={{ width: 80, padding: '8px 10px', border: '1.5px solid var(--line)', borderRadius: 9 }}
                            />
                          </td>
                          <td className="row">
                            <button className="btn btn-primary btn-sm" onClick={() => void releasePayment(p)}>
                              ✅ Confirmar e liberar
                            </button>
                            {store && (
                              <button className="btn btn-ghost btn-sm" onClick={() => void activateStore(store, days)}>
                                Liberar {days} dia(s)
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <h3 style={{ marginTop: 22 }}>✉️ Ativação manual por e-mail</h3>
            <div className="field-row">
              <Field label="E-mail da cliente">
                <input type="email" value={actEmail} onChange={(e) => setActEmail(e.target.value)} placeholder="cliente@email.com" />
              </Field>
              <Field label="Dias de acesso">
                <input type="number" min={1} value={actDays} onChange={(e) => setActDays(Number(e.target.value) || 30)} />
              </Field>
            </div>
            <button className="btn btn-primary" onClick={activateByEmail}>Ativar por e-mail</button>
          </div>

          <div className="card">
            <h2>🏬 Lojas clientes</h2>
            <div className="grid3" style={{ marginBottom: 18 }}>
              <Field label="Nome da loja">
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex.: Bella Modas" />
              </Field>
              <Field label="Nome da lojista">
                <input value={newOwner} onChange={(e) => setNewOwner(e.target.value)} placeholder="Ex.: Ana Souza" />
              </Field>
              <Field label="E-mail *">
                <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="cliente@email.com" />
              </Field>
            </div>
            <button className="btn btn-pink" onClick={createClientStore}>➕ Cadastrar loja cliente</button>

            {stores.length === 0 ? (
              <p className="empty">Nenhuma loja cadastrada ainda.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 18 }}>
                <table className="tbl">
                  <thead><tr><th>Loja</th><th>Lojista</th><th>E-mail</th><th>Plano</th><th>Dias restantes</th><th>Status</th><th></th></tr></thead>
                  <tbody>
                    {stores.map((s) => {
                      const days = s.planDaysLeft ?? s.daysLeft ?? 0;
                      const isActive = s.status === 'active' || s.active || days > 0;
                      return (
                        <tr key={String(s.id)}>
                          <td><strong>{s.name}</strong></td>
                          <td>{s.ownerName || '—'}</td>
                          <td>{s.ownerEmail || s.email || '—'}</td>
                          <td>{s.planName || s.plan || '—'}</td>
                          <td>
                            <input
                              type="number"
                              min={0}
                              defaultValue={days}
                              style={{ width: 80, padding: '8px 10px', border: '1.5px solid var(--line)', borderRadius: 9 }}
                              onBlur={(e) => {
                                const v = Number(e.target.value);
                                if (v !== days) void savePlanDays(s, v);
                              }}
                              title="Edite os dias e clique fora para salvar"
                            />
                          </td>
                          <td>
                            {isActive ? (
                              <span className="badge badge-green">Ativa</span>
                            ) : s.releasedWithoutCharge ? (
                              <span className="badge badge-amber">Liberada · cobrança pendente</span>
                            ) : (
                              <span className="badge badge-gray">Inativa</span>
                            )}
                          </td>
                          <td className="row">
                            <button className="btn btn-ghost btn-sm" onClick={() => setViewStore(s)}>
                              👁️ Ver layout da cliente
                            </button>
                            <button className="btn btn-primary btn-sm" onClick={() => void activateStore(s, 30)}>
                              Ativar 30 dias
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <h2>💳 Minha fintech — receber assinaturas</h2>
            <p className="sub">Dados da sua conta InfinityPay. É esta chave Pix e este link que aparecem para as clientes na tela de pagamento.</p>
            <div className="field-row">
              <Field label="Nome da conta">
                <input value={fintech.accountName || ''} onChange={(e) => setFintech({ ...fintech, accountName: e.target.value })} placeholder="Ex.: Ludimila Agency" />
              </Field>
              <Field label="E-mail da conta">
                <input type="email" value={fintech.accountEmail || ''} onChange={(e) => setFintech({ ...fintech, accountEmail: e.target.value })} placeholder="voce@email.com" />
              </Field>
            </div>
            <div className="field-row">
              <Field label="Chave Pix">
                <input value={fintech.pixKey || ''} onChange={(e) => setFintech({ ...fintech, pixKey: e.target.value })} placeholder="CPF, CNPJ, e-mail ou aleatória" />
              </Field>
              <Field label="Link de pagamento">
                <input value={fintech.paymentLink || ''} onChange={(e) => setFintech({ ...fintech, paymentLink: e.target.value })} placeholder="https://…" />
              </Field>
            </div>
            <Field label="ID da conta (InfinityPay)">
              <input value={fintech.accountId || ''} onChange={(e) => setFintech({ ...fintech, accountId: e.target.value })} placeholder="Ex.: acc_123…" />
            </Field>
            <button className="btn btn-primary" onClick={saveFintech}>Salvar dados da fintech</button>
          </div>
        </div>
      </main>
    </div>
  );
}
