import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { engine } from '../audio/engine';
import { PatternTrainer } from '../components/PatternTrainer';
import { Tuner } from '../components/Tuner';
import { ChordDiagram, Icon } from '../components/ui';
import { LESSONS } from '../content/basics';

export function LessonPage() {
  const { lessonId = '' } = useParams();
  const navigate = useNavigate();
  const idx = LESSONS.findIndex((l) => l.id === lessonId);
  const lesson = idx >= 0 ? LESSONS[idx] : null;
  const [activeChord, setActiveChord] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    setActiveChord(null);
  }, [lessonId]);

  if (!lesson) {
    return (
      <div className="page">
        <div className="empty-card">
          <h3>Урок не найден</h3>
          <Link to="/basics" className="btn btn-primary">
            Ко всем урокам
          </Link>
        </div>
      </div>
    );
  }

  const prev = idx > 0 ? LESSONS[idx - 1] : null;
  const next = idx < LESSONS.length - 1 ? LESSONS[idx + 1] : null;

  return (
    <div className="page lesson-page">
      <Link to="/basics" className="back-link">
        <Icon name="chevronLeft" size={18} /> Основы
      </Link>

      <header className="lesson-head">
        <div className="eyebrow">
          Урок {idx + 1} из {LESSONS.length} · {lesson.minutes} мин
        </div>
        <h1 className="page-title">{lesson.title}</h1>
        <p className="page-lead">{lesson.subtitle}</p>
      </header>

      <div className="lesson-blocks">
        {lesson.blocks.map((b, bi) => {
          switch (b.type) {
            case 'text':
              return (
                <section key={bi} className="lesson-block lesson-text">
                  {b.paragraphs.map((p, pi) => (
                    <p key={pi}>{p}</p>
                  ))}
                </section>
              );
            case 'chords':
              return (
                <section key={bi} className="lesson-block">
                  <div className="chord-gallery chord-gallery-lesson">
                    {b.chords.map((c) => (
                      <button
                        key={c}
                        className={'chord-card' + (activeChord === c ? ' active' : '')}
                        onClick={() => {
                          engine.previewChord(c);
                          setActiveChord(c);
                        }}
                        aria-label={`Послушать аккорд ${c}`}
                      >
                        <ChordDiagram symbol={c} size={124} active={activeChord === c} />
                        <span>{c}</span>
                      </button>
                    ))}
                  </div>
                  {b.hint && <p className="block-hint">{b.hint}</p>}
                </section>
              );
            case 'tuner':
              return (
                <section key={bi} className="lesson-block lesson-tuner-block">
                  <Tuner compact />
                </section>
              );
            case 'pattern':
              return (
                <section key={bi} className="lesson-block">
                  <PatternTrainer rhythm={b.rhythm} chordOptions={b.chords} defaultChord={b.defaultChord} baseBpm={b.baseBpm} note={b.note} />
                </section>
              );
            case 'tips':
              return (
                <section key={bi} className="lesson-block tips-card">
                  <h3>
                    <Icon name="check" size={18} /> Запомни
                  </h3>
                  <ul>
                    {b.items.map((t, ti) => (
                      <li key={ti}>{t}</li>
                    ))}
                  </ul>
                </section>
              );
            case 'steps':
              return (
                <section key={bi} className="steps-grid">
                  {b.items.map((it, si) => (
                    <div key={si} className="step-card">
                      <b>{it.title}</b>
                      <p>{it.text}</p>
                    </div>
                  ))}
                </section>
              );
            case 'cta':
              return (
                <section key={bi} className="cta-card">
                  <div>
                    <h3>{b.text}</h3>
                  </div>
                  <button className="btn btn-primary" onClick={() => navigate(b.to)}>
                    {b.label} <Icon name="arrowRight" size={18} />
                  </button>
                </section>
              );
            default:
              return null;
          }
        })}
      </div>

      <nav className="lesson-nav">
        {prev ? (
          <Link to={`/basics/${prev.id}`} className="lesson-nav-link prev">
            <span>← Предыдущий</span>
            <b>{prev.title}</b>
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link to={`/basics/${next.id}`} className="lesson-nav-link next">
            <span>Следующий →</span>
            <b>{next.title}</b>
          </Link>
        ) : (
          <Link to="/" className="lesson-nav-link next">
            <span>Дальше →</span>
            <b>К песням</b>
          </Link>
        )}
      </nav>
    </div>
  );
}
