import { engine } from '../audio/engine';
import { STANDARD_TUNING, Tuner, noteLabel } from '../components/Tuner';
import { Icon } from '../components/ui';

export function TunerPage() {
  return (
    <div className="page tuner-page">
      <div className="eyebrow">Инструмент</div>
      <h1 className="page-title">
        Тюнер <span className="accent">и строй</span>
      </h1>
      <p className="page-lead">
        Стандартный строй: E – A – D – G – B – E. Включи микрофон, дёрни струну и крути колок, пока стрелка не встанет на середину.
      </p>

      <section className="tuner-card">
        <Tuner />
      </section>

      <section className="tuning-notes">
        <h2>Эталонные ноты</h2>
        <p className="muted-small">Нажми на струну, чтобы услышать, как она должна звучать.</p>
        <div className="tuning-grid">
          {STANDARD_TUNING.map((s) => (
            <button key={s.num} className="tuning-note" onClick={() => engine.previewNote(s.midi)} aria-label={`Послушать ${noteLabel(s.midi)}`}>
              <b>{noteLabel(s.midi)}</b>
              <span>{s.num}-я струна · {s.hz.toFixed(1)} Гц</span>
              <Icon name="volume" size={18} />
            </button>
          ))}
        </div>
      </section>

      <section className="tips-card">
        <h3>
          <Icon name="headphones" size={18} /> Чтобы тюнер не ошибался
        </h3>
        <ul>
          <li>Играй по одной струне и дай ей прозвучать — двум одновременно тюнер не обрадуется.</li>
          <li>Лучше не использовать тюнер во время громкого аккомпанемента: надень наушники или выключи звук.</li>
          <li>Если стрелка скачет между двумя нотами — дёрни струну чуть сильнее и подожди секунду.</li>
        </ul>
      </section>
    </div>
  );
}
