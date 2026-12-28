import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Icon, Logo } from '../components/ui';
import { login, register, showToast, useApp } from '../store';

type Mode = 'login' | 'register' | 'forgot';

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Что-то пошло не так. Попробуй ещё раз.';
}

export function AuthPage() {
  const app = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<Mode>(() => (params.get('mode') === 'register' ? 'register' : 'login'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // forgot password flow
  const [forgotStep, setForgotStep] = useState<'email' | 'code'>('email');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const userId = app.user?.id ?? null;
  useEffect(() => {
    if (userId) navigate('/profile', { replace: true });
  }, [userId, navigate]);

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
    setNotice(null);
    setForgotStep('email');
  };

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    if (!email.trim() || !password) {
      setError('Заполни почту и пароль');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      setError('Пароль должен быть не короче 8 символов');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
        showToast('С возвращением! Прогресс синхронизирован', 'success');
        navigate('/profile', { replace: true });
      } else {
        const res = await register(email.trim(), password, name.trim());
        if (res.mailSent) {
          showToast('Аккаунт создан! Код подтверждения отправлен на почту', 'success');
        } else if (!res.mailConfigured) {
          showToast('Аккаунт создан и синхронизация включена', 'success');
        } else {
          showToast('Аккаунт создан, но письмо не отправилось — попробуй подтвердить почту позже', 'info');
        }
        navigate('/profile', { replace: true });
      }
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const submitForgotEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Похоже, в адресе почты опечатка');
      return;
    }
    setBusy(true);
    try {
      await api.forgotPassword(email.trim());
      setForgotStep('code');
      setNotice('Если такая почта зарегистрирована, на неё отправлен код из 6 цифр. Код действует 15 минут.');
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const submitForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (newPassword.length < 8) {
      setError('Новый пароль должен быть не короче 8 символов');
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Код — это 6 цифр из письма');
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword(email.trim(), code.trim(), newPassword);
      showToast('Пароль обновлён — войди с новым паролем', 'success');
      setMode('login');
      setPassword('');
      setCode('');
      setNewPassword('');
      setNotice('Пароль обновлён. Теперь можно войти.');
      setError(null);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <Logo size={44} />
          <div>
            <div className="eyebrow">Path of Strings</div>
            <h1>{mode === 'login' ? 'Вход в аккаунт' : mode === 'register' ? 'Создать аккаунт' : 'Восстановление пароля'}</h1>
          </div>
        </div>

        {mode !== 'forgot' && (
          <>
            <p className="auth-lead">
              {mode === 'login'
                ? 'Войди, чтобы прогресс, избранное, тексты и статистика были на всех устройствах.'
                : 'Один аккаунт — один прогресс на компьютере и iPhone. Гостевой прогресс перенесётся автоматически.'}
            </p>

            <form className="form" onSubmit={submitAuth}>
              {mode === 'register' && (
                <label className="field">
                  <span>Имя (необязательно)</span>
                  <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Как тебя называть" maxLength={40} autoComplete="nickname" />
                </label>
              )}
              <label className="field">
                <span>Почта</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" inputMode="email" required />
              </label>
              <label className="field">
                <span>Пароль</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Минимум 8 символов' : 'Твой пароль'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  minLength={mode === 'register' ? 8 : undefined}
                  required
                />
              </label>
              {error && <div className="form-error">{error}</div>}
              {notice && <div className="form-notice">{notice}</div>}
              <button className="btn btn-primary btn-big btn-block" disabled={busy} type="submit">
                {busy ? 'Секунду…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
              </button>
            </form>

            <div className="auth-links">
              {mode === 'login' ? (
                <>
                  <button className="link-btn" onClick={() => switchMode('forgot')}>
                    Забыли пароль?
                  </button>
                  <span>
                    Нет аккаунта?{' '}
                    <button className="link-btn strong" onClick={() => switchMode('register')}>
                      Создать
                    </button>
                  </span>
                </>
              ) : (
                <span>
                  Уже есть аккаунт?{' '}
                  <button className="link-btn strong" onClick={() => switchMode('login')}>
                    Войти
                  </button>
                </span>
              )}
            </div>
          </>
        )}

        {mode === 'forgot' && (
          <>
            {forgotStep === 'email' ? (
              <>
                <p className="auth-lead">Укажи почту аккаунта — пришлём код для сброса пароля.</p>
                <form className="form" onSubmit={submitForgotEmail}>
                  <label className="field">
                    <span>Почта</span>
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required />
                  </label>
                  {error && <div className="form-error">{error}</div>}
                  <button className="btn btn-primary btn-big btn-block" disabled={busy} type="submit">
                    {busy ? 'Отправляем…' : 'Получить код'}
                  </button>
                </form>
              </>
            ) : (
              <form className="form" onSubmit={submitForgotReset}>
                <p className="auth-lead">
                  Код отправлен на <b>{email}</b>. Введи его и придумай новый пароль.
                </p>
                <label className="field">
                  <span>Код из письма</span>
                  <input type="text" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6 цифр" inputMode="numeric" autoComplete="one-time-code" required />
                </label>
                <label className="field">
                  <span>Новый пароль</span>
                  <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Минимум 8 символов" autoComplete="new-password" required />
                </label>
                {error && <div className="form-error">{error}</div>}
                {notice && <div className="form-notice">{notice}</div>}
                <button className="btn btn-primary btn-big btn-block" disabled={busy} type="submit">
                  {busy ? 'Сохраняем…' : 'Сменить пароль'}
                </button>
              </form>
            )}
            <div className="auth-links">
              <button className="link-btn" onClick={() => switchMode('login')}>
                <Icon name="chevronLeft" size={15} /> Назад ко входу
              </button>
            </div>
          </>
        )}

        <p className="auth-fine">
          Продолжая, ты соглашаешься с тем, что приложение учебное и не содержит полных текстов песен. <Link to="/rights">Правообладателям</Link>
        </p>
      </div>
    </div>
  );
}
