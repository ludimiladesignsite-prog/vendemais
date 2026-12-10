import { useCallback, useEffect, useState } from 'react';
import { api, isAdminUser, type Store, type User } from './api';
import Auth from './pages/Auth';
import AdminDashboard from './pages/AdminDashboard';
import ClientDashboard from './pages/ClientDashboard';
import { Logo } from './components/Logo';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [selected, setSelected] = useState<Store | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');

  // criação de loja (até 3 por conta)
  const [newStoreName, setNewStoreName] = useState('');
  const [creating, setCreating] = useState(false);

  const loadSession = useCallback(async () => {
    setChecking(true);
    try {
      const me = await api.getMe();
      setUser(me);
      if (!isAdminUser(me)) {
        const list = await api.listMyStores().catch(() => [] as Store[]);
        setStores(list);
        if (list.length > 0) setSelected(list[0]);
      }
    } catch {
      setUser(null);
      setStores([]);
      setSelected(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  async function refreshStores() {
    try {
      const list = await api.listMyStores();
      setStores(list);
      if (selected) {
        const updated = list.find((s) => String(s.id) === String(selected.id));
        if (updated) setSelected(updated);
      }
    } catch {
      // mantém a lista atual
    }
  }

  async function logout() {
    try {
      await api.logout();
    } catch {
      // ignora erro de logout
    }
    setUser(null);
    setStores([]);
    setSelected(null);
  }

  async function createStore() {
    if (!newStoreName.trim()) {
      setError('Dê um nome para a sua loja.');
      return;
    }
    if (stores.length >= 3) {
      setError('Cada conta pode ter até 3 lojas.');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const created = await api.createStore({ name: newStoreName.trim(), ownerName: user?.name || '' });
      setNewStoreName('');
      await refreshStores();
      setSelected(created);
    } catch (err: any) {
      setError(err.message || 'Não foi possível criar a loja.');
    } finally {
      setCreating(false);
    }
  }

  if (checking) {
    return (
      <div className="auth-wrap">
        <Logo size={72} />
        <p style={{ color: '#66756d' }}>Carregando VendeMais…</p>
      </div>
    );
  }

  if (!user) {
    return <Auth onAuth={loadSession} />;
  }

  if (isAdminUser(user)) {
    return <AdminDashboard user={user} onLogout={logout} />;
  }

  if (!selected) {
    return (
      <div className="shell">
        <header className="topbar">
          <div className="brand-mini">
            <Logo size={36} />
            <span>
              Vende<em>Mais</em>
            </span>
          </div>
          <span className="spacer" />
          <span className="user-chip">{user.name}</span>
          <button className="btn btn-ghost btn-sm" onClick={logout}>Sair</button>
        </header>
        <main className="main">
          <div className="page-head">
            <div>
              <h1>Suas lojas</h1>
              <p>Você pode ter até 3 lojas por conta. Escolha uma para entrar ou crie a primeira.</p>
            </div>
          </div>
          {error && <div className="error-box">{error}</div>}
          {stores.length > 0 && (
            <div className="store-pick" style={{ marginBottom: 20 }}>
              {stores.map((s) => (
                <button key={String(s.id)} className="store-tile" onClick={() => setSelected(s)}>
                  <b>🏬 {s.name}</b>
                  <span style={{ color: '#66756d', fontSize: 14 }}>
                    {s.planName || s.plan || 'Sem plano'} · {(s.planDaysLeft ?? s.daysLeft ?? 0)} dia(s)
                  </span>
                </button>
              ))}
            </div>
          )}
          {stores.length < 3 && (
            <div className="card" style={{ maxWidth: 520 }}>
              <h2>{stores.length === 0 ? 'Crie sua primeira loja' : 'Criar outra loja'}</h2>
              <div className="field">
                <label>Nome da loja</label>
                <input
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                  placeholder="Ex.: Bella Modas"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void createStore();
                  }}
                />
              </div>
              <button className="btn btn-primary" onClick={createStore} disabled={creating}>
                {creating ? 'Criando…' : '✨ Criar loja'}
              </button>
            </div>
          )}
          <footer className="auth-footer" style={{ marginTop: 28 }}>
            VendeMais é um app da <strong>Ludimila Agency</strong> · Instagram{' '}
            <a href="https://instagram.com/ludimilaagency" target="_blank" rel="noreferrer">@ludimilaagency</a>
          </footer>
        </main>
      </div>
    );
  }

  return (
    <ClientDashboard
      user={user}
      store={selected}
      stores={stores}
      onSelectStore={setSelected}
      onStoresChanged={refreshStores}
      onLogout={logout}
    />
  );
}
