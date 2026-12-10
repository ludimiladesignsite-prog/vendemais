import { useState } from 'react';
import { api } from '../api';
import { Logo, BrandName } from '../components/Logo';

export default function Auth({ onAuth }: { onAuth: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setOk('');
    if (!email.trim() || !password) {
      setError('Informe e-mail e senha.');
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError('Informe seu nome.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await api.login({ email: email.trim(), password });
      } else {
        await api.signup({ name: name.trim(), email: email.trim(), password });
        setOk('Conta criada com sucesso! Você já pode entrar.');
      }
      onAuth();
    } catch (err: any) {
      setError(err.message || 'Não foi possível continuar. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand">
          <Logo size={64} />
          <div>
            <BrandName />
            <p className="brand-tag">Gestão completa para a sua loja vender mais.</p>
          </div>
        </div>

        <div className="auth-tabs">
          <button className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>
            Entrar
          </button>
          <button className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>
            Criar conta
          </button>
        </div>

        {error && <div className="error-box">{error}</div>}
        {ok && <div className="ok-box">{ok}</div>}

        <form onSubmit={submit}>
          {mode === 'signup' && (
            <div className="field">
              <label>Seu nome</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Maria Silva" autoComplete="name" />
            </div>
          )}
          <div className="field">
            <label>E-mail</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@loja.com" autoComplete="email" />
          </div>
          <div className="field">
            <label>Senha</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Sua senha" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          </div>
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Aguarde…' : mode === 'login' ? 'Entrar na minha loja' : 'Criar minha conta grátis'}
          </button>
        </form>

        <p style={{ fontSize: 13.5, color: '#66756d', textAlign: 'center', marginTop: 16 }}>
          {mode === 'login'
            ? 'Ainda não tem conta? Crie uma em segundos, só com e-mail e senha.'
            : 'Sem cartão de crédito. Você testa o painel completo por 10 minutos.'}
        </p>
      </div>

      <footer className="auth-footer">
        VendeMais é um app da <strong>Ludimila Agency</strong>
        <br />
        Instagram:{' '}
        <a href="https://instagram.com/ludimilaagency" target="_blank" rel="noreferrer">
          @ludimilaagency
        </a>
      </footer>
    </div>
  );
}
