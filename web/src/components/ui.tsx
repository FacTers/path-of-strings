import { type ReactNode, useEffect } from 'react';
import { getVoicing } from '../music/chords';
import { useApp } from '../store';

/* ------------------------------------------------------------------ */
/* Logo                                                                */
/* ------------------------------------------------------------------ */

export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id="pos-logo-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd27a" />
          <stop offset="0.55" stopColor="#ffb347" />
          <stop offset="1" stopColor="#ff7a1a" />
        </linearGradient>
      </defs>
      <path
        d="M32 4c9 0 24 24 24 38 0 10-10 18-24 18S8 52 8 42C8 28 23 4 32 4z"
        fill="url(#pos-logo-grad)"
      />
      <path d="M23 19v28M29 15v36M35 15v36M41 19v28" stroke="#1a130c" strokeWidth="2.4" strokeLinecap="round" opacity="0.85" />
      <circle cx="32" cy="40" r="4.2" fill="#1a130c" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

const ICONS: Record<string, ReactNode> = {
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="6.5" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" stroke="none" />
      <rect x="13.9" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  restart: (
    <>
      <path d="M4 12a8 8 0 1 0 2.6-5.9" />
      <path d="M4 4.5V9h4.5" />
    </>
  ),
  loop: (
    <>
      <path d="M17 2.5l3.5 3.5L17 9.5" />
      <path d="M3.5 11V9.5A3.5 3.5 0 0 1 7 6h13.5" />
      <path d="M7 21.5L3.5 18 7 14.5" />
      <path d="M20.5 13v1.5A3.5 3.5 0 0 1 17 18H3.5" />
    </>
  ),
  path: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z" fill="currentColor" stroke="none" />
    </>
  ),
  book: (
    <>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </>
  ),
  tuner: <path d="M2 12h3.2l2.3-7 4 14 3-10.5 1.7 3.5H22" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c.8-4 4-6.5 8-6.5s7.2 2.5 8 6.5" />
    </>
  ),
  cloud: <path d="M17.5 19a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.2 9.6 4.5 4.5 0 0 0 7 19z" />,
  cloudCheck: (
    <>
      <path d="M17.5 18a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.2 8.6 4.5 4.5 0 0 0 7 18z" />
      <path d="M9 12.6l2.2 2.2 4-4.2" />
    </>
  ),
  cloudOff: (
    <>
      <path d="M17.5 18a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.2 8.6 4.5 4.5 0 0 0 7 18z" />
      <path d="M4 4l16 16" />
    </>
  ),
  headphones: (
    <>
      <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
      <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z" />
      <path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <path d="M12 19v3" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4" />
      <path d="M7 9l5-5 5 5" />
      <path d="M4 20h16" />
    </>
  ),
  check: <path d="M5 12.5l4.6 4.6L19.5 6.8" />,
  chevronLeft: <path d="M15 5.5L8.5 12 15 18.5" />,
  chevronRight: <path d="M9 5.5L15.5 12 9 18.5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  star: <path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.3 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.6l6.1-.8z" />,
  metronome: (
    <>
      <path d="M9.5 3h5l4 18h-13z" />
      <path d="M12 16l4.5-8.5" />
      <path d="M8 17h8" />
    </>
  ),
  music: (
    <>
      <path d="M9 18V5l11-2v13" />
      <circle cx="6.2" cy="18" r="2.8" />
      <circle cx="17.2" cy="16" r="2.8" />
    </>
  ),
  file: (
    <>
      <path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z" />
      <path d="M14 2.5V8h5.5" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17z" />
      <path d="M13.5 6.5l3 3" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="M4 7.5l8 6 8-6" />
    </>
  ),
  logout: (
    <>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="M15 8l4 4-4 4" />
      <path d="M19 12H9" />
    </>
  ),
  arrowRight: (
    <>
      <path d="M4 12h15" />
      <path d="M13 6l6 6-6 6" />
    </>
  ),
  volume: (
    <>
      <path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z" />
      <path d="M15.5 9a4 4 0 0 1 0 6" />
    </>
  ),
  hand: (
    <>
      <path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11" />
      <path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11" />
      <path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7" />
      <path d="M17 11.5V9a1.5 1.5 0 0 1 3 0v5.5c0 3.6-2.6 6.5-6.2 6.5h-1.3c-2.4 0-4-1.1-5.3-3L4.5 13.5a1.6 1.6 0 0 1 2.5-2l1 1.5" />
    </>
  ),
};

export function Icon({ name, size = 22, className = '', filled = false }: { name: string; size?: number; className?: string; filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={'icon ' + className}
      aria-hidden="true"
    >
      {ICONS[name] ?? <circle cx="12" cy="12" r="8" />}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Chord diagram                                                       */
/* ------------------------------------------------------------------ */

export function ChordDiagram({ symbol, size = 150, active = false, className = '' }: { symbol: string; size?: number; active?: boolean; className?: string }) {
  const hand = useApp().data.settings.hand ?? 'right';
  const v = getVoicing(symbol);
  const W = 128;
  const H = 150;
  const left = 26;
  const step = 15.6;
  const right = left + step * 5;
  const top = 34;
  const fretGap = 21;
  const xOf = (i: number) => {
    const x = left + i * step;
    return hand === 'left' ? right + left - x : x;
  };
  const accent = active ? '#ffb347' : '#f4ede2';
  const dotColor = active ? '#ffb347' : '#ffd9a0';

  const body = (
    <>
      {/* strings */}
      {Array.from({ length: 6 }, (_, i) => (
        <line key={'s' + i} x1={xOf(i)} y1={top} x2={xOf(i)} y2={top + fretGap * 5} stroke="#6c6153" strokeWidth={i < 3 ? 1.6 : 1.1} />
      ))}
      {/* frets */}
      {Array.from({ length: 5 }, (_, f) => (
        <line key={'f' + f} x1={left - 3} y1={top + f * fretGap} x2={right + 3} y2={top + f * fretGap} stroke={f === 0 && (v?.baseFret ?? 1) === 1 ? '#e9dfd0' : '#3d352b'} strokeWidth={f === 0 && (v?.baseFret ?? 1) === 1 ? 3.4 : 1.2} />
      ))}
      {/* base fret label */}
      {v && v.baseFret > 1 && (
        <text x={8} y={top + fretGap * 0.62} fontSize="11" fill="#a39a8b" fontWeight="700">
          {v.baseFret}fr
        </text>
      )}
    </>
  );

  if (!v) {
    return (
      <div className={'diagram diagram-empty ' + className} style={{ width: size, height: size }} aria-label={'Аккорд ' + symbol}>
        <span>{symbol}</span>
      </div>
    );
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={size} height={(size * H) / W} className={'diagram ' + className} role="img" aria-label={`Аппликатура ${symbol}`}>
      {body}
      {/* open / muted markers */}
      {v.frets.map((f, i) => {
        if (f === 0) return <circle key={'o' + i} cx={xOf(i)} cy={top - 11} r={4} fill="none" stroke="#a39a8b" strokeWidth="1.6" />;
        if (f === null) return <path key={'x' + i} d={`M${xOf(i) - 4} ${top - 15}L${xOf(i) + 4} ${top - 7}M${xOf(i) + 4} ${top - 15}L${xOf(i) - 4} ${top - 7}`} stroke="#8a8175" strokeWidth="1.8" strokeLinecap="round" />;
        return null;
      })}
      {/* barre */}
      {v.barre && (() => {
        const rel = 1; // barre always sits at baseFret
        const [from, to] = v.barre;
        const x1 = Math.min(xOf(from), xOf(to));
        const x2 = Math.max(xOf(from), xOf(to));
        const y = top + (rel - 0.5) * fretGap;
        return <rect x={x1 - 6} y={y - 6} width={x2 - x1 + 12} height={12} rx={6} fill={dotColor} opacity={active ? 1 : 0.92} />;
      })()}
      {/* dots */}
      {v.frets.map((f, i) => {
        if (f === null || f === 0) return null;
        const rel = f - v.baseFret + 1;
        if (rel < 1 || rel > 5) return null;
        // skip the middle of the barre to avoid dot-on-bar clutter (still draw endpoints)
        return <circle key={'d' + i} cx={xOf(i)} cy={top + (rel - 0.5) * fretGap} r={6.4} fill={dotColor} />;
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Small UI atoms                                                      */
/* ------------------------------------------------------------------ */

export function Pill({ children, tone = 'default', className = '' }: { children: ReactNode; tone?: 'default' | 'amber' | 'good' | 'dim' | 'danger'; className?: string }) {
  return <span className={`pill pill-${tone} ${className}`}>{children}</span>;
}

export function Stars({ value, max = 5 }: { value: number; max?: number }) {
  return (
    <span className="stars" aria-label={`Сложность ${value} из ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={i < value ? 'star on' : 'star'} />
      ))}
    </span>
  );
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal ' + (wide ? 'modal-wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function ToastHost() {
  const toast = useApp().toast;
  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.kind}`} role="status">
      {toast.text}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="spinner-wrap">
      <div className="spinner" />
      {label && <div className="spinner-label">{label}</div>}
    </div>
  );
}

export function SyncDot({ size = 18 }: { size?: number }) {
  const app = useApp();
  let name = 'cloud';
  let cls = 'sync-guest';
  let label = 'Гостевой режим';
  if (app.token) {
    switch (app.syncStatus) {
      case 'synced':
        name = 'cloudCheck';
        cls = 'sync-ok';
        label = 'Прогресс сохранён';
        break;
      case 'syncing':
        name = 'cloud';
        cls = 'sync-busy';
        label = 'Синхронизация…';
        break;
      case 'dirty':
        name = 'cloud';
        cls = 'sync-busy';
        label = 'Есть несохранённые изменения';
        break;
      case 'offline':
        name = 'cloudOff';
        cls = 'sync-off';
        label = 'Офлайн — сохраним, когда появится сеть';
        break;
      case 'error':
        name = 'cloudOff';
        cls = 'sync-err';
        label = 'Ошибка синхронизации';
        break;
      default:
        name = 'cloud';
        label = 'Ожидание';
    }
  }
  return (
    <span className={`sync-dot ${cls}`} title={label}>
      <Icon name={name} size={size} />
    </span>
  );
}
