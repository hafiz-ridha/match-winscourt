import { refereeCandidates } from '../../../shared/referee.ts';
import type { Match } from '../../../shared/types.ts';
import { Avatar, Sheet, useRun } from '../../components/ui.tsx';
import { courtName, nameOf, type Ctx } from './helpers.ts';

/**
 * Host menunjuk pemain yang tidak bermain jadi wasit match ini.
 * Disarankan yang antrian mainnya paling jauh, supaya tidak terpotong jadwal mainnya sendiri.
 */
export function RefereePicker({ ctx, m, onClose }: { ctx: Ctx; m: Match; onClose: () => void }) {
  const { s } = ctx;
  const { run, busy } = useRun();
  const list = refereeCandidates(s, m);
  const pick = (playerId: string | null, name?: string) =>
    run(async () => {
      await ctx.act({ type: 'setReferee', matchId: m.id, playerId });
      onClose();
    }, name ? `${name} jadi wasit ${courtName(s, m.court)}` : 'Wasit dilepas');
  const when = (n: number | null) => (n === null ? 'belum ada jadwal main' : n === 0 ? 'main berikutnya' : `main lagi ${n} ronde lagi`);
  return (
    <Sheet open onClose={onClose} title={`Wasit ${courtName(s, m.court)}`}>
      <p className="small mute">
        Pemain yang ditunjuk bisa mencatat skor match ini dari HP-nya sendiri, termasuk wasit suara. Urutan: antrian main paling jauh dulu. Wasit tiap lapangan harus berbeda.
      </p>
      {m.referee && (
        <div className="row-between small">
          <span>
            Sekarang: <b>{nameOf(s, m.referee)}</b>
          </span>
          <button className="btn btn-ghost btn-xs" disabled={busy} onClick={() => pick(null)}>
            Lepas
          </button>
        </div>
      )}
      {list.length === 0 ? (
        <div className="card card-surface small mute center">Tidak ada pemain yang sedang tidak main.</div>
      ) : (
        <div className="plist">
          {list.map(({ player: p, inRounds, busyRef }, i) => (
            <div key={p.id} className="prow">
              <Avatar name={p.name} gender={p.gender} id={p.id} avatar={p.avatar} photo={p.photo} />
              <div className="grow">
                <div className="row" style={{ gap: 6 }}>
                  <b className="small truncate">{p.name}</b>
                  {i === 0 && !busyRef && <span className="chip chip-lime tiny">Disarankan</span>}
                  {p.id === m.referee && <span className="chip tiny">wasit sekarang</span>}
                </div>
                <div className="tiny mute">
                  {when(inRounds)}
                  {p.status !== 'active' ? ` · ${p.status === 'rest' ? 'istirahat' : 'terlambat'}` : ''}
                  {busyRef ? ` · sedang wasit ${courtName(s, busyRef.court)}` : ''}
                </div>
              </div>
              <button className={`btn btn-xs ${i === 0 && !busyRef ? 'btn-primary' : 'btn-ghost'}`} disabled={busy || p.id === m.referee || !!busyRef} onClick={() => pick(p.id, p.name)}>
                Pilih
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="hint">Pemain yang ditunjuk harus sudah masuk sebagai dirinya (lewat link sesi + PIN) di HP-nya.</p>
    </Sheet>
  );
}
