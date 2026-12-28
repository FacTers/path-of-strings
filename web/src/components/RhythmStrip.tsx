import type { Rhythm } from '../types';

export function tokenGlyph(token: string): string {
  switch (token) {
    case 'D':
      return '↓';
    case 'U':
      return '↑';
    case 'd':
      return '×';
    case 'u':
      return '×';
    case '-':
      return '·';
    case 'b':
      return 'Б';
    case 'P':
      return 'Б+';
    default: {
      const m = /^p([1-6])$/.exec(token);
      if (m) return m[1];
      return token;
    }
  }
}

export function tokenTitle(token: string): string {
  switch (token) {
    case 'D':
      return 'удар вниз';
    case 'U':
      return 'удар вверх';
    case 'd':
    case 'u':
      return 'глухой удар';
    case '-':
      return 'пауза';
    case 'b':
      return 'басовая струна';
    case 'P':
      return 'бас + верхние струны';
    default: {
      const m = /^p([1-6])$/.exec(token);
      if (m) return `щипок ${m[1]}-й струны`;
      return token;
    }
  }
}

export function RhythmStrip({ rhythm, activeIdx = -1, small = false }: { rhythm: Rhythm; activeIdx?: number; small?: boolean }) {
  const { steps, res } = rhythm;
  return (
    <div className={'rstrip' + (small ? ' rstrip-small' : '')} style={{ ['--res' as string]: String(res) }} role="img" aria-label={rhythm.name}>
      {steps.map((token, i) => {
        const isRest = token === '-';
        const beatStart = i % res === 0;
        const cls = [
          'rstrip-cell',
          isRest ? 'rest' : 'hit',
          i === activeIdx ? 'active' : '',
          beatStart ? 'beat-start' : '',
          /^p[1-6]$/.test(token) ? 'pluck' : '',
        ].join(' ');
        return (
          <div key={i} className={cls} title={tokenTitle(token)}>
            <span>{tokenGlyph(token)}</span>
          </div>
        );
      })}
    </div>
  );
}
