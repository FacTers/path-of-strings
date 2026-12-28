import { Link } from 'react-router-dom';
import { Icon } from '../components/ui';
import { LESSONS } from '../content/basics';

export function BasicsPage() {
  return (
    <div className="page basics-page">
      <div className="eyebrow">Мини-курс</div>
      <h1 className="page-title">
        Основы <span className="accent">гитары</span>
      </h1>
      <p className="page-lead">
        Семь коротких уроков, чтобы уверенно взять первые песни: посадка, строй, первые аккорды, бой, перебор и баррэ. Всё можно потрогать прямо в браузере.
      </p>

      <div className="lesson-grid">
        {LESSONS.map((l, i) => (
          <Link key={l.id} to={`/basics/${l.id}`} className="lesson-card">
            <div className="lesson-num">{String(i + 1).padStart(2, '0')}</div>
            <div className="lesson-info">
              <h3>{l.title}</h3>
              <p>{l.subtitle}</p>
              <span className="lesson-meta">{l.minutes} мин · {l.blocks.length} шагов</span>
            </div>
            <span className="lesson-arrow">
              <Icon name="arrowRight" size={20} />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
