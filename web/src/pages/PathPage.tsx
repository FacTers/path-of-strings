import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon, Pill, Spinner, Stars } from '../components/ui';
import { combinedPractice, learnedCount, practiceStreak, toggleFavorite, totalPracticeSeconds, useApp, localDateKey, refreshCatalog } from '../store';
import type { SongSummary } from '../types';

const TIERS = [
  { tier: 1 as const, label: 'Ступень 1', title: 'Первые аккорды', desc: 'Простые открытые аккорды и ровный бой. С этих песен начинают все.' },
  { tier: 2 as const, label: 'Ступень 2', title: 'Бой и перебор', desc: 'Учишься держать ритм, менять бой и добавлять выразительность.' },
  { tier: 3 as const, label: 'Ступень 3', title: 'Средний уровень', desc: 'Баррэ, быстрые смены аккордов и более длинные формы.' },
  { tier: 4 as const, label: 'Цель', title: 'Песня-мечта', desc: 'Ради неё всё затевалось. Когда пройдёшь ступени — она твоя.' },
];

function fmtDuration(sec: number): string {
  if (!sec) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function SongCard({ song }: { song: SongSummary }) {
  const app = useApp();
  const prog = app.data.songs[song.id];
  const fav = app.data.favorites.ids.includes(song.id);
  const goal = song.tier === 4;
  return (
    <div className={'song-card' + (goal ? ' song-card-goal' : '')}>
      <Link to={`/song/${song.id}`} className="song-card-link">
        <div className="song-card-top">
          <span className="song-artist">{song.artist}</span>
          <span className="song-diff">
            <Stars value={song.difficulty} />
            <em>{song.difficultyLabel}</em>
          </span>
        </div>
        <h3 className="song-title">{song.title}</h3>
        <p className="song-desc">{song.description}</p>
        <div className="song-meta">
          <span className="meta-chip">
            <Icon name="metronome" size={14} /> {song.bpm} bpm
          </span>
          <span className="meta-chip">{song.key}</span>
          {song.capo > 0 && <span className="meta-chip">капо {song.capo}</span>}
          {song.durationSec > 0 && <span className="meta-chip">{fmtDuration(song.durationSec)}</span>}
        </div>
        <div className="song-skills">
          {song.skills.slice(0, 3).map((s) => (
            <span key={s} className="skill-tag">
              {s}
            </span>
          ))}
        </div>
      </Link>
      <div className="song-card-foot">
        <div className="song-status">
          {prog?.status === 'learned' && <Pill tone="good">выучена</Pill>}
          {prog?.status === 'learning' && <Pill tone="amber">учу</Pill>}
          {prog?.status === 'want' && <Pill tone="dim">хочу выучить</Pill>}
          {!prog?.status && <Pill tone="dim">не начата</Pill>}
          {prog?.bestTempo ? <span className="best-tempo">лучший темп {prog.bestTempo}%</span> : null}
        </div>
        <div className="song-card-actions">
          <button
            className={'star-btn' + (fav ? ' active' : '')}
            aria-label={fav ? 'Убрать из избранного' : 'В избранное'}
            onClick={(e) => {
              e.preventDefault();
              toggleFavorite(song.id);
            }}
          >
            <Icon name="star" size={18} filled={fav} />
          </button>
          <Link to={`/practice/${song.id}`} className="round-go" aria-label={`Играть ${song.title}`}>
            <Icon name="play" size={18} />
          </Link>
        </div>
      </div>
    </div>
  );
}

export function PathPage() {
  const app = useApp();
  const [filter, setFilter] = useState<'all' | 'fav'>('all');
  const favIds = app.data.favorites.ids;
  const catalog = app.catalog;
  const shown = useMemo(() => (filter === 'fav' ? catalog.filter((s) => favIds.includes(s.id)) : catalog), [catalog, filter, favIds]);

  const totalMin = Math.round(totalPracticeSeconds(app) / 60);
  const streak = practiceStreak(app);
  const learned = learnedCount(app);
  const today = combinedPractice(app)[localDateKey()] || 0;

  return (
    <div className="page path-page">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">Твой путь · {new Date().getFullYear()}</div>
          <h1>
            Учись играть на песнях, <span className="accent">которые любишь</span>
          </h1>
          <p className="hero-sub">
            Караоке с аккордами, бой и перебор под метроном, понятный чек-лист по каждой секции. От первых четырёх аккордов до «Некрономикона».
          </p>
          <div className="hero-actions">
            <Link to="/basics" className="btn btn-primary">
              <Icon name="book" size={18} /> Начать с основ
            </Link>
            <Link to="/tuner" className="btn btn-ghost">
              <Icon name="tuner" size={18} /> Настроить гитару
            </Link>
          </div>
        </div>
        <div className="hero-stats">
          <div className="stat-card">
            <b>{totalMin}</b>
            <span>минут практики</span>
          </div>
          <div className="stat-card">
            <b>{streak}</b>
            <span>{streak === 1 ? 'день подряд' : streak > 1 && streak < 5 ? 'дня подряд' : 'дней подряд'}</span>
          </div>
          <div className="stat-card">
            <b>{learned}</b>
            <span>{learned === 1 ? 'выученная песня' : 'выученных песен'}</span>
          </div>
          <div className="hero-today">
            {today >= 30 ? (
              <>
                <Icon name="check" size={16} /> Сегодня уже позанимался: {Math.round(today / 60)} мин
              </>
            ) : (
              <>
                <Icon name="music" size={16} /> Сегодня ещё не играл — 10 минут хватит для серии
              </>
            )}
          </div>
        </div>
      </section>

      <div className="catalog-bar">
        <div className="seg">
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
            Все песни <span>{catalog.length}</span>
          </button>
          <button className={filter === 'fav' ? 'active' : ''} onClick={() => setFilter('fav')}>
            <Icon name="star" size={15} filled={filter === 'fav'} /> Избранное <span>{favIds.length}</span>
          </button>
        </div>
        <div className="catalog-note">Сложность растёт от ступени к ступени · темп можно замедлять до 50%</div>
      </div>

      {!app.catalogReady && catalog.length === 0 && <Spinner label="Загружаем каталог…" />}

      {app.catalogReady && catalog.length === 0 && (
        <div className="empty-card">
          <h3>Каталог не загрузился</h3>
          <p>{app.catalogError || 'Проверь соединение с интернетом и попробуй ещё раз.'}</p>
          <button className="btn btn-primary" onClick={() => void refreshCatalog()}>
            Повторить
          </button>
        </div>
      )}

      {catalog.length > 0 &&
        TIERS.map((t) => {
          const songs = shown.filter((s) => s.tier === t.tier);
          if (!songs.length) return null;
          return (
            <section key={t.tier} className={'tier tier-' + t.tier}>
              <header className="tier-head">
                <div className="tier-label">{t.label}</div>
                <div className="tier-titles">
                  <h2>{t.title}</h2>
                  <p>{t.desc}</p>
                </div>
                <div className="tier-count">{songs.length} {songs.length === 1 ? 'песня' : songs.length < 5 ? 'песни' : 'песен'}</div>
              </header>
              <div className="song-grid">
                {songs.map((s) => (
                  <SongCard key={s.id} song={s} />
                ))}
              </div>
            </section>
          );
        })}

      {filter === 'fav' && catalog.length > 0 && shown.length === 0 && (
        <div className="empty-card">
          <h3>В избранном пока пусто</h3>
          <p>Нажми на звёздочку у песни — она появится здесь и синхронизируется между устройствами.</p>
        </div>
      )}
    </div>
  );
}
