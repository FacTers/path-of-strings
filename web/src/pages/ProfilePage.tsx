import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Icon, Logo, Modal, Pill, SyncDot } from '../components/ui';
import { APP_VERSION } from '../config';
import {
  combinedPractice,
  learnedCount,
  localDateKey,
  logout,
  patchUser,
  practiceStreak,
  showToast,
  syncNow,
  totalPracticeSeconds,
  updateSettings,
  useApp,
} from '../store';

const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

function fmtMinutes(sec: number): string {
  if (sec < 60) return `${sec} с`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} мин`;
  return `${Math.floor(m / 60)} ч ${m % 60} мин`;
}

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Что-то пошло не так';
}

export function ProfilePage() {
  const app = useApp();
  const navigate = useNavigate();
  const [nameOpen, setNameOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyStep, setVerifyStep] = useState<'send' | 'code'>('send');
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [nameBusy, setNameBusy] = useState(false);

  const totalSec = totalPracticeSeconds(app);
  const totalMin = Math.round(totalSec / 60);
  const streak = practiceStreak(app);
  const learned = learnedCount(app);
  const today = combinedPractice(app)[localDateKey()] || 0;
  const settings = app.data.settings;
  const isIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

  const chart = useMemo(() => {
    const map = combinedPractice(app);
    const days: { key: string; label: string; sec: number; today: boolean }[] = [];
    const now = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = localDateKey(d);
      days.push({ key, label: WEEKDAYS[d.getDay()], sec: map[key] || 0, today: i === 0 });
    }
    return days;
  }, [app]);
  const chartMax = Math.max(60, ...chart.map((d) => d.sec));

  const openName = () => {
    setNameDraft(app.user?.name ?? '');
    setNameOpen(true);
  };
  const saveName = async () => {
    if (!app.token || nameBusy) return;
    const name = nameDraft.trim();
    if (!name) {
      showToast('Имя не может быть пустым', 'error');
      return;
    }
    setNameBusy(true);
    try {
      const res = await api.updateProfile(app.token, name);
      await patchUser(res.user);
      setNameOpen(false);
      showToast('Имя обновлено', 'success');
    } catch (e) {
      showToast(errText(e), 'error');
    } finally {
      setNameBusy(false);
    }
  };

  const openVerify = async () => {
    if (!app.token) return;
    setVerifyOpen(true);
    setVerifyMsg(null);
    setVerifyCode('');
    setVerifyStep('send');
  };
  const sendVerifyCode = async () => {
    if (!app.token || verifyBusy) return;
    setVerifyBusy(true);
    setVerifyMsg(null);
    try {
      const res = await api.sendVerify(app.token);
      if (res.alreadyVerified) {
        await patchUser({ emailVerified: true });
        setVerifyOpen(false);
        return;
      }
      setVerifyStep('code');
      setVerifyMsg(`Код отправлен на ${app.user?.email}. Проверь почту (и папку «Спам»).`);
    } catch (e) {
      setVerifyMsg(errText(e));
    } finally {
      setVerifyBusy(false);
    }
  };
  const confirmVerifyCode = async () => {
    if (!app.token || verifyBusy) return;
    setVerifyBusy(true);
    setVerifyMsg(null);
    try {
      const res = await api.confirmVerify(app.token, verifyCode.trim());
      await patchUser(res.user);
      setVerifyOpen(false);
      showToast('Почта подтверждена — спасибо!', 'success');
    } catch (e) {
      setVerifyMsg(errText(e));
    } finally {
      setVerifyBusy(false);
    }
  };

  const syncText = !app.token
    ? ''
    : app.syncStatus === 'synced'
      ? 'Прогресс сохранён в облаке'
      : app.syncStatus === 'syncing'
        ? 'Синхронизируем…'
        : app.syncStatus === 'offline'
          ? 'Нет сети — сохраним, когда появится соединение'
          : app.syncStatus === 'error'
            ? 'Ошибка синхронизации — попробуй ещё раз'
            : 'Есть локальные изменения';

  return (
    <div className="page profile-page">
      <div className="eyebrow">Профиль</div>
      <h1 className="page-title">
        {app.user ? app.user.name : 'Гостевой режим'}
      </h1>

      {!app.user && (
        <section className="account-card account-guest">
          <div className="account-main">
            <div className="account-avatar">
              <Icon name="user" size={26} />
            </div>
            <div>
              <h3>Прогресс пока хранится только на этом устройстве</h3>
              <p>Создай аккаунт или войди — и прогресс, избранное, тексты песен и статистика будут на всех устройствах. Гостевой прогресс перенесётся автоматически.</p>
            </div>
          </div>
          <div className="account-actions">
            <Link to="/auth?mode=register" className="btn btn-primary">
              Создать аккаунт
            </Link>
            <Link to="/auth" className="btn btn-ghost">
              Войти
            </Link>
          </div>
        </section>
      )}

      {app.user && app.token && (
        <section className="account-card">
          <div className="account-main">
            <div className="account-avatar">{app.user.name.slice(0, 1).toUpperCase()}</div>
            <div className="account-info">
              <h3>
                {app.user.name}{' '}
                <button className="mini-icon-btn" onClick={openName} aria-label="Изменить имя" title="Изменить имя">
                  <Icon name="edit" size={15} />
                </button>
              </h3>
              <div className="account-email">
                {app.user.email}
                {app.user.emailVerified ? (
                  <Pill tone="good">
                    <Icon name="check" size={12} /> подтверждена
                  </Pill>
                ) : (
                  <>
                    <Pill tone="amber">не подтверждена</Pill>
                    <button className="link-btn small" onClick={() => void openVerify()}>
                      Подтвердить
                    </button>
                  </>
                )}
              </div>
              <div className={`account-sync sync-${app.syncStatus}`}>
                <SyncDot size={16} />
                <span>{syncText}</span>
                {app.lastSyncAt && <i>· {new Date(app.lastSyncAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</i>}
                {app.syncStatus !== 'syncing' && (
                  <button className="link-btn small" onClick={() => void syncNow()}>
                    Синхронизировать
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="account-actions">
            <button
              className="btn btn-ghost btn-danger-ghost"
              onClick={async () => {
                await logout();
                showToast('Ты вышел из аккаунта. Гостевой прогресс на этом устройстве очищен', 'info');
                navigate('/');
              }}
            >
              <Icon name="logout" size={17} /> Выйти
            </button>
          </div>
        </section>
      )}

      <section className="stats-grid">
        <div className="stat-card">
          <b>{totalMin}</b>
          <span>минут практики</span>
        </div>
        <div className="stat-card">
          <b>{streak}</b>
          <span>дней подряд</span>
        </div>
        <div className="stat-card">
          <b>{learned}</b>
          <span>выучено песен</span>
        </div>
        <div className="stat-card">
          <b>{Math.round(today / 60)}</b>
          <span>минут сегодня</span>
        </div>
      </section>

      <section className="chart-card">
        <div className="chart-head">
          <h2>Практика за 14 дней</h2>
          <span className="muted-small">{totalSec > 0 ? `всего ${fmtMinutes(totalSec)}` : 'сыграй первую минуту — столбик появится'}</span>
        </div>
        <div className="chart" role="img" aria-label="Минуты практики за последние 14 дней">
          {chart.map((d) => (
            <div key={d.key} className={'chart-col' + (d.today ? ' today' : '')} title={`${d.key}: ${Math.round(d.sec / 60)} мин`}>
              <div className="chart-bar-wrap">
                <div className="chart-bar" style={{ height: `${d.sec > 0 ? Math.max(6, Math.round((d.sec / chartMax) * 100)) : 0}%` }} />
              </div>
              <span className="chart-day">{d.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="settings-card">
        <h2>Настройки</h2>
        <div className="setting-row">
          <div>
            <b>Рука</b>
            <span>Левша видит зеркальные аппликатуры</span>
          </div>
          <div className="seg seg-small">
            <button className={(settings.hand ?? 'right') === 'right' ? 'active' : ''} onClick={() => updateSettings({ hand: 'right' })}>
              Правша
            </button>
            <button className={settings.hand === 'left' ? 'active' : ''} onClick={() => updateSettings({ hand: 'left' })}>
              Левша
            </button>
          </div>
        </div>
        <div className="setting-row">
          <div>
            <b>Отсчёт перед стартом</b>
            <span>4 щелчка метронома перед практикой</span>
          </div>
          <button className={'switch' + ((settings.countIn ?? true) ? ' on' : '')} onClick={() => updateSettings({ countIn: !(settings.countIn ?? true) })} aria-label="Отсчёт перед стартом" aria-pressed={settings.countIn ?? true}>
            <span />
          </button>
        </div>
        <div className="setting-row">
          <div>
            <b>Громкость аккомпанемента</b>
            <span>Синтезированная гитара и бас</span>
          </div>
          <input type="range" min={0} max={1} step={0.05} value={settings.accompVol ?? 0.8} onChange={(e) => updateSettings({ accompVol: Number(e.target.value) })} aria-label="Громкость аккомпанемента" />
        </div>
        <div className="setting-row">
          <div>
            <b>Громкость метронома</b>
            <span>Щелчки на каждой доле</span>
          </div>
          <input type="range" min={0} max={1} step={0.05} value={settings.metronomeVol ?? 0.6} onChange={(e) => updateSettings({ metronomeVol: Number(e.target.value) })} aria-label="Громкость метронома" />
        </div>
        {settings.hand === 'left' && <p className="settings-note">Зеркальные аппликатуры включены: струны на схемах отражаются слева направо.</p>}
      </section>

      {isIOS && !standalone && (
        <section className="hint-card hint-good install-card">
          <span className="hint-icon">
            <Icon name="upload" size={18} />
          </span>
          <p>
            <b>Установи на iPhone:</b> в Safari нажми «Поделиться» → «На экран „Домой“». Приложение откроется без адресной строки, как обычное, и будет работать офлайн.
          </p>
        </section>
      )}

      <section className="about-card">
        <div className="about-brand">
          <Logo size={34} />
          <div>
            <b>Path of Strings</b>
            <span>версия {APP_VERSION} · PWA для ПК и iPhone</span>
          </div>
        </div>
        <div className="about-links">
          <Link to="/tuner" className="btn btn-soft btn-sm">
            <Icon name="tuner" size={15} /> Тюнер
          </Link>
          <Link to="/basics" className="btn btn-soft btn-sm">
            <Icon name="book" size={15} /> Основы
          </Link>
          <Link to="/rights" className="btn btn-soft btn-sm">
            Правообладателям
          </Link>
        </div>
      </section>

      {nameOpen && (
      <Modal title="Имя профиля" onClose={() => setNameOpen(false)}>
        <label className="field">
          <span>Как тебя называть</span>
          <input type="text" value={nameDraft} maxLength={40} onChange={(e) => setNameDraft(e.target.value)} placeholder="Имя" />
        </label>
        <div className="modal-actions">
          <span className="flex-1" />
          <button className="btn btn-ghost" onClick={() => setNameOpen(false)}>
            Отмена
          </button>
          <button className="btn btn-primary" disabled={nameBusy} onClick={() => void saveName()}>
            {nameBusy ? 'Сохраняем…' : 'Сохранить'}
          </button>
        </div>
      </Modal>
      )}

      {verifyOpen && (
      <Modal title="Подтверждение почты" onClose={() => setVerifyOpen(false)}>
        {verifyStep === 'send' && (
          <>
            <p className="modal-hint">
              Отправим 6-значный код на <b>{app.user?.email}</b>. Он понадобится, чтобы подтвердить почту и защитить аккаунт.
            </p>
            {verifyMsg && <div className="form-error">{verifyMsg}</div>}
            <div className="modal-actions">
              <span className="flex-1" />
              <button className="btn btn-ghost" onClick={() => setVerifyOpen(false)}>
                Позже
              </button>
              <button className="btn btn-primary" disabled={verifyBusy} onClick={() => void sendVerifyCode()}>
                {verifyBusy ? 'Отправляем…' : 'Отправить код'}
              </button>
            </div>
          </>
        )}
        {verifyStep === 'code' && (
          <>
            {verifyMsg && <div className="form-notice">{verifyMsg}</div>}
            <label className="field">
              <span>Код из письма</span>
              <input type="text" value={verifyCode} onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6 цифр" inputMode="numeric" autoComplete="one-time-code" />
            </label>
            <div className="modal-actions">
              <button className="link-btn" disabled={verifyBusy} onClick={() => void sendVerifyCode()}>
                Отправить ещё раз
              </button>
              <span className="flex-1" />
              <button className="btn btn-primary" disabled={verifyBusy || verifyCode.length < 6} onClick={() => void confirmVerifyCode()}>
                {verifyBusy ? 'Проверяем…' : 'Подтвердить'}
              </button>
            </div>
          </>
        )}
      </Modal>
      )}
    </div>
  );
}
