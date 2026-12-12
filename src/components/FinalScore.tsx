/** Popup skor akhir setelah Finish: pemenang (avatar & trofi), skor, rincian set, di atas kembang api. */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Player, Side } from '../../shared/types.ts';
import { Trophy } from './Icons.tsx';
import { Avatar } from './ui.tsx';

export interface FinalInfo {
  court: string;
  round?: number;
  namesA: string;
  namesB: string;
  /** Untuk avatar; kosong = tanpa avatar (papan skor lokal). */
  playersA: Player[];
  playersB: Player[];
  a: number;
  b: number;
  /** Rincian set/game (padel/tenis), mis. "6–4, 6–3". */
  detail: string;
  winner: Side | null;
  sent: boolean;
}

/** Popup skor akhir (di atas kembang api). Setelah skor tersimpan, otomatis kembali ke ronde dalam beberapa detik. */
export function FinalScore({ f, onClose, actionLabel = 'Kembali ke ronde' }: { f: FinalInfo; onClose: () => void; actionLabel?: string }) {
  const [left, setLeft] = useState(6);
  useEffect(() => {
    if (!f.sent) return;
    if (left <= 0) {
      onClose();
      return;
    }
    const t = setTimeout(() => setLeft((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [f.sent, left]); // eslint-disable-line react-hooks/exhaustive-deps
  const faces = (ps: Player[]) => ps.length > 0 && (
    <span className="av-stack">
      {ps.map((p) => (
        <Avatar key={p.id} name={p.name} gender={p.gender} id={p.id} avatar={p.avatar} photo={p.photo} />
      ))}
    </span>
  );
  const winners = f.winner === 'a' ? f.playersA : f.winner === 'b' ? f.playersB : [];
  const winNames = f.winner === 'a' ? f.namesA : f.winner === 'b' ? f.namesB : '';
  const team = (names: string, ps: Player[], score: number, side: Side) => (
    <div className={`final-team${f.winner === side ? ' win' : ''}`}>
      {faces(ps)}
      <div className="final-names">{names}</div>
      <div className="final-num num">{score}</div>
    </div>
  );
  return createPortal(
    <div className="final-scrim" role="dialog" aria-modal aria-label="Skor akhir">
      <div className="final-card rise">
        {f.winner ? (
          <div className="final-winner">
            <span className={`final-win-faces${winners.length ? '' : ' none'}`}>
              {winners.map((p) => (
                <Avatar key={p.id} name={p.name} gender={p.gender} id={p.id} avatar={p.avatar} photo={p.photo} />
              ))}
              <span className="final-trophy" aria-hidden>
                <Trophy size={18} />
              </span>
            </span>
            <div className="eyebrow">Pemenang</div>
            <h2 className="final-win-name">{winNames}</h2>
          </div>
        ) : (
          <>
            <span className="final-trophy big" aria-hidden>
              <Trophy size={26} />
            </span>
            <h2 className="final-win-name">Hasil seri</h2>
          </>
        )}
        <div className="eyebrow" style={{ marginTop: 4 }}>Skor akhir</div>
        <div className="tiny mute">
          {f.court}
          {f.round ? ` · Ronde ${f.round}` : ''}
        </div>
        <div className="final-row">
          {team(f.namesA, f.playersA, f.a, 'a')}
          <span className="final-dash">–</span>
          {team(f.namesB, f.playersB, f.b, 'b')}
        </div>
        {f.detail && <div className="small mute num">{f.detail}</div>}
        <button className="btn btn-primary btn-block btn-lg" disabled={!f.sent} onClick={onClose}>
          {f.sent ? `${actionLabel} (${left})` : 'Menyimpan skor…'}
        </button>
      </div>
    </div>,
    document.body,
  );
}
