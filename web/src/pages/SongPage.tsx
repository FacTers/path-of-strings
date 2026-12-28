import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon, Modal, Pill, Spinner, Stars, ChordDiagram } from '../components/ui';
import { buildTimeline } from '../music/timeline';
import { countLyricLines } from '../music/lyrics';
import { loadSong, peekSong, setCheck, setLyrics, setSongStatus, showToast, toggleFavorite, useApp } from '../store';
import type { Song, SongStatus } from '../types';

const STATUS_OPTIONS: { value: SongStatus; label: string }[] = [
  { value: 'want', label: 'Хочу выучить' },
  { value: 'learning', label: 'Учу' },
  { value: 'learned', label: 'Выучил' },
];

const SECTION_ITEMS = [
  { key: 'accords', label: 'Выучил(а) аккорды секции' },
  { key: 'slow', label: 'Меняю аккорды без пауз на 60–70% темпа' },
  { key: 'tempo', label: 'Играю секцию в темпе' },
];

export function SongPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const app = useApp();
  const [song, setSong] = useState<Song | null>(() => peekSong(id));
  const [error, setError] = useState<string | null>(null);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [lyricsDraft, setLyricsDraft] = useState('');

  useEffect(() => {
    let alive = true;
    setError(null);
    const cached = peekSong(id);
    if (cached) setSong(cached);
    loadSong(id)
      .then((s) => {
        if (alive) setSong(s);
      })
      .catch(() => {
        if (alive && !cached) setError('Не удалось загрузить песню. Проверь соединение и попробуй ещё раз.');
      });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [id]);

  const prog = app.data.songs[id];
  const storedLyrics = app.data.lyrics[id]?.text ?? '';
  const fav = app.data.favorites.ids.includes(id);

  const lyricInfo = useMemo(() => (song ? countLyricLines(song) : 0), [song]);
  const timeline = useMemo(() => (song ? buildTimeline(song) : null), [song]);

  if (error && !song) {
    return (
      <div className="page">
        <div className="empty-card">
          <h3>Упс</h3>
          <p>{error}</p>
          <Link className="btn btn-primary" to="/">
            На главную
          </Link>
        </div>
      </div>
    );
  }
  if (!song) {
    return (
      <div className="page">
        <Spinner label="Загружаем песню…" />
      </div>
    );
  }

  const totalChecks = song.sections.length * SECTION_ITEMS.length;
  const doneChecks = Object.values(prog?.checks || {}).filter(Boolean).length;
  const status = prog?.status ?? null;
  const openLyrics = () => {
    setLyricsDraft(storedLyrics);
    setLyricsOpen(true);
  };
  const saveLyrics = () => {
    setLyrics(id, lyricsDraft);
    setLyricsOpen(false);
    const lines = countLyricLines(song);
    showToast(lyricsDraft.trim() ? 'Текст сохранён и появится в караоке' : 'Текст удалён', 'success');
    void lines;
  };

  const practiceHref = (sectionId?: string) => `/practice/${song.id}${sectionId ? `?s=${sectionId}` : ''}`;
  const allChords = song.chordsUsed || [];

  return (
    <div className="page song-page">
      <Link to="/" className="back-link">
        <Icon name="chevronLeft" size={18} /> К песням
      </Link>

      <header className="song-hero">
        <div className="song-hero-main">
          <div className="eyebrow">{song.artist}</div>
          <h1>{song.title}</h1>
          <p className="song-lead">{song.description}</p>
          <div className="song-hero-meta">
            <Pill tone="amber">
              <Stars value={song.difficulty} /> {song.difficultyLabel}
            </Pill>
            <span className="meta-chip">
              <Icon name="metronome" size={14} /> {song.bpm} bpm
            </span>
            <span className="meta-chip">тональность {song.key}</span>
            {song.capo > 0 && <span className="meta-chip">каподастр {song.capo}</span>}
            <span className="meta-chip">{timeline?.lines.length ?? 0} строк · {song.sections.length} секций</span>
          </div>
          <div className="song-skills song-skills-big">
            {song.skills.map((s) => (
              <span key={s} className="skill-tag">
                {s}
              </span>
            ))}
          </div>
        </div>
        <div className="song-hero-cta">
          <button className={'favorite-btn' + (fav ? ' active' : '')} onClick={() => toggleFavorite(song.id)}>
            <Icon name="star" size={20} filled={fav} /> {fav ? 'В избранном' : 'В избранное'}
          </button>
          <Link to={practiceHref()} className="btn btn-primary btn-big">
            <Icon name="play" size={20} /> Играть песню
          </Link>
          <div className="song-hero-progress">
            <div className="progress-line">
              <span style={{ width: `${totalChecks ? Math.round((doneChecks / totalChecks) * 100) : 0}%` }} />
            </div>
            <small>
              Чек-лист: {doneChecks} из {totalChecks} {prog?.bestTempo ? `· лучший темп ${prog.bestTempo}%` : ''}
            </small>
          </div>
        </div>
      </header>

      <section className="status-row">
        <div className="status-label">Статус песни</div>
        <div className="seg seg-status">
          {STATUS_OPTIONS.map((o) => (
            <button key={o.value} className={status === o.value ? 'active' : ''} onClick={() => setSongStatus(song.id, status === o.value ? null : o.value)}>
              {o.label}
            </button>
          ))}
        </div>
      </section>

      {song.note && (
        <div className="hint-card">
          <span className="hint-icon">
            <Icon name="music" size={18} />
          </span>
          <p>{song.note}</p>
        </div>
      )}

      <section className="song-block">
        <h2>Аккорды песни</h2>
        <div className="chord-gallery">
          {allChords.map((c) => (
            <button key={c} className="chord-card" onClick={() => navigate(practiceHref())} title="Открыть практику">
              <ChordDiagram symbol={c} size={104} />
              <span>{c}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="song-block">
        <div className="block-head">
          <h2>Текст для караоке</h2>
          <button className="btn btn-ghost btn-sm" onClick={openLyrics}>
            <Icon name="edit" size={16} /> {storedLyrics ? 'Изменить текст' : 'Вставить текст песни'}
          </button>
        </div>
        {storedLyrics ? (
          <div className="hint-card hint-good">
            <span className="hint-icon">
              <Icon name="check" size={18} />
            </span>
            <p>
              Твой текст сохранён ({storedLyrics.split(/\r?\n/).filter((l) => l.trim()).length} строк) и синхронизируется с аккаунтом. В караоке строки подсвечиваются по мере игры.
            </p>
          </div>
        ) : (
          <div className="hint-card">
            <span className="hint-icon">
              <Icon name="file" size={18} />
            </span>
            <p>
              Полные тексты песен защищены авторским правом, поэтому здесь только короткие подсказки (2–3 слова) и аккорды. Вставь свой текст один раз — приложение разложит его по строкам, подсветит в караоке и сохранит в аккаунте. Нужно {lyricInfo} строк.
            </p>
          </div>
        )}
      </section>

      <section className="song-block">
        <div className="block-head">
          <h2>Разбор по секциям</h2>
          <span className="muted-small">Отмечай пункты по мере освоения — прогресс сохраняется сам</span>
        </div>
        <div className="section-list">
          {song.sections.map((sec) => {
            const rhythm = song.rhythms[sec.rhythm || song.defaultRhythm];
            const chords = Array.from(new Set(sec.lines.flatMap((l) => l.chords.map((c) => c.chord))));
            const beats = sec.lines.reduce((a, l) => a + l.beats, 0);
            const secDone = SECTION_ITEMS.filter((it) => prog?.checks?.[`${sec.id}.${it.key}`]).length;
            return (
              <article key={sec.id} className={'section-card' + (secDone === SECTION_ITEMS.length ? ' section-done' : '')}>
                <div className="section-card-head">
                  <div>
                    <div className="section-kind">{sec.kind === 'chorus' ? 'припев' : sec.kind === 'verse' ? 'куплет' : sec.kind === 'intro' ? 'вступление' : sec.kind === 'outro' ? 'кода' : sec.kind === 'bridge' ? 'бридж' : sec.kind === 'prechorus' ? 'предприпев' : sec.kind === 'instrumental' ? 'инструментал' : 'секция'}</div>
                    <h3>{sec.title}</h3>
                  </div>
                  <div className="section-meta">
                    <span>{beats} долей</span>
                    {rhythm && <span>{rhythm.name}</span>}
                  </div>
                </div>
                {sec.note && <p className="section-note">{sec.note}</p>}
                <div className="section-chords">
                  {chords.map((c) => (
                    <span key={c} className="chord-chip">
                      {c}
                    </span>
                  ))}
                </div>
                <div className="check-list">
                  {SECTION_ITEMS.map((it) => {
                    const key = `${sec.id}.${it.key}`;
                    const on = !!prog?.checks?.[key];
                    return (
                      <label key={it.key} className={'check-item' + (on ? ' checked' : '')}>
                        <input type="checkbox" checked={on} onChange={(e) => setCheck(song.id, key, e.target.checked)} />
                        <span className="checkbox-ui">
                          <Icon name="check" size={14} />
                        </span>
                        <span>{it.label}</span>
                      </label>
                    );
                  })}
                </div>
                <div className="section-foot">
                  <span className="muted-small">
                    {secDone}/{SECTION_ITEMS.length} пунктов
                  </span>
                  <Link to={practiceHref(sec.id)} className="btn btn-soft btn-sm">
                    <Icon name="play" size={15} /> Тренировать секцию
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {song.source && (
        <p className="source-note">
          Схема аккордов и ритм составлены по открытым разборам ({song.source}) и тональностям оригинала. Тайминги строк ориентировочные: подстраивай темп и сдвиг под свою запись.
        </p>
      )}

      {lyricsOpen && (
      <Modal title="Текст песни для караоке" onClose={() => setLyricsOpen(false)} wide>
        <p className="modal-hint">
          Вставь текст песни: одна строка = одна строка караоке. Служебные пометки в квадратных скобках вроде [Куплет] можно не убирать — приложение их пропустит. В этой песне {lyricInfo} вокальных строк.
        </p>
        <textarea
          className="lyrics-textarea"
          value={lyricsDraft}
          onChange={(e) => setLyricsDraft(e.target.value)}
          placeholder={'Вставь сюда текст песни…\nКаждая строка — с новой строки.'}
          rows={14}
          spellCheck={false}
        />
        <div className="modal-actions">
          {storedLyrics && (
            <button
              className="btn btn-danger-ghost"
              onClick={() => {
                setLyrics(id, '');
                setLyricsOpen(false);
                showToast('Текст удалён', 'info');
              }}
            >
              Удалить текст
            </button>
          )}
          <span className="flex-1" />
          <button className="btn btn-ghost" onClick={() => setLyricsOpen(false)}>
            Отмена
          </button>
          <button className="btn btn-primary" onClick={saveLyrics}>
            Сохранить
          </button>
        </div>
        <p className="modal-fine">Текст хранится в твоём аккаунте и виден только тебе. Пожалуйста, используй его для личной практики.</p>
      </Modal>
      )}
    </div>
  );
}
