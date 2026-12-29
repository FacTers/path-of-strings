import { useMemo, useState } from 'react';
import { countLyricLines } from '../music/lyrics';
import { setLyrics, showToast, useApp } from '../store';
import type { Song } from '../types';
import { Modal } from './ui';

/**
 * «Свой текст песни»: пользователь вставляет текст один раз, строки раскладываются
 * по караоке-строкам песни, сохраняются в аккаунте и синхронизируются на все устройства.
 */
export function LyricsModal({ song, onClose }: { song: Song; onClose: () => void }) {
  const app = useApp();
  const stored = app.data.lyrics[song.id]?.text ?? '';
  const [draft, setDraft] = useState(stored);
  const lyricInfo = useMemo(() => countLyricLines(song), [song]);
  const enteredLines = draft.split(/\r?\n/).filter((l) => l.trim() && !/^\s*[\[(].*[\])]\s*$/.test(l)).length;

  const save = () => {
    setLyrics(song.id, draft);
    onClose();
    showToast(draft.trim() ? 'Текст сохранён и появится в караоке' : 'Текст удалён', 'success');
  };

  const remove = () => {
    setLyrics(song.id, '');
    onClose();
    showToast('Текст удалён', 'info');
  };

  return (
    <Modal title="Текст песни для караоке" onClose={onClose} wide>
      <p className="modal-hint">
        Вставь текст песни: одна строка = одна строка караоке. Служебные пометки вроде [Куплет] можно не убирать — приложение их пропустит. В этой песне {lyricInfo} вокальных строк, у тебя сейчас {enteredLines}.
      </p>
      <textarea
        className="lyrics-textarea"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={'Вставь сюда текст песни…\nКаждая строка — с новой строки.'}
        rows={14}
        spellCheck={false}
        autoFocus
      />
      <div className="modal-actions">
        {stored && (
          <button className="btn btn-danger-ghost" onClick={remove}>
            Удалить текст
          </button>
        )}
        <span className="flex-1" />
        <button className="btn btn-ghost" onClick={onClose}>
          Отмена
        </button>
        <button className="btn btn-primary" onClick={save}>
          Сохранить
        </button>
      </div>
      <p className="modal-fine">
        Текст хранится в твоём аккаунте, виден только тебе и синхронизируется между устройствами. Пожалуйста, используй его для личной практики.
      </p>
    </Modal>
  );
}
