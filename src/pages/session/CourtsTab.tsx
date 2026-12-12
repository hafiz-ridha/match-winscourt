import { useState } from 'react';
import { courtNow, currentRound, nextAppearance, roundDone } from '../../../shared/engine.ts';
import { formatInfo } from '../../../shared/formats.ts';
import { isFreeSchedule } from '../../../shared/schedule.ts';
import { refereeDuties } from '../../../shared/referee.ts';
import { matchScore } from '../../../shared/standings.ts';
import type { Match, Session } from '../../../shared/types.ts';
import { computeScore, scoreSummary } from '../../../shared/scoring.ts';
import { fmtTime } from '../../../shared/util.ts';
import { useNow } from '../../api.ts';
import { CourtArt } from '../../components/CourtArt.tsx';
import { Chevron, Lock, Plus, Shuffle, Whistle } from '../../components/Icons.tsx';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar, Sheet, useRun } from '../../components/ui.tsx';
import { canScoreMatch, courtName, isMine, nameOf, shortCourt, teamNames, type Ctx } from './helpers.ts';
import { MatchCard } from './MatchCard.tsx';
import { JoinCta, ShareCard } from './PlayersTab.tsx';
import { Summary } from './Summary.tsx';

const START_EARLY = 15 * 60_000;

export function CourtsTab({ ctx, onTab }: { ctx: Ctx; onTab: (t: string) => void }) {
  const { s } = ctx;
  if (s.status === 'draft') return <Lobby ctx={ctx} onTab={onTab} />;
  if (s.status === 'finished') return <Summary ctx={ctx} />;
  return <Live ctx={ctx} />;
}

function Lobby({ ctx, onTab }: { ctx: Ctx; onTab: (t: string) => void }) {
  const { s, isHost, role } = ctx;
  const now = useNow(5000);
  const { run, busy } = useRun();
  const active = s.players.filter((p) => p.status === 'active').length;
  const waiting = s.players.filter((p) => p.status === 'waitlist').length;
  const opensAt = new Date(s.start).getTime() - START_EARLY;
  const canStart = isFreeSchedule(s) || now >= opensAt;
  const info = formatInfo(s.format);
  return (
    <div className="stack">
      <div className="card hero stack">
        <CourtArt sport={s.sport} teamSize={s.teamSize} />
        <div className="row-between">
          <div>
            <div className="small mute">Menunggu pemain</div>
            <h2>{active} sudah siap</h2>
          </div>
          {waiting > 0 && (
            <button className="chip chip-warn" style={{ border: 0, cursor: 'pointer' }} onClick={() => onTab('players')}>
              {waiting} menunggu persetujuan
            </button>
          )}
        </div>
        {s.settings.levelBalance && <p className="tiny mute">Level aktif: tiap pertandingan, total level kedua tim dibuat setara.</p>}
        {info.fixedPairs && <p className="tiny mute">Format ini memakai pasangan tetap. Atur pasangan di tab Pemain.</p>}
        {info.clubs && <p className="tiny mute">Bagi pemain ke Klub A dan Klub B di tab Pemain.</p>}
        {isHost && (
          <>
            <button className="btn btn-primary btn-block" disabled={busy || !canStart} onClick={() => run(() => ctx.act({ type: 'start' }), 'Sesi dimulai')}>
              Mulai sesi
            </button>
            {!canStart && (
              <p className="tiny mute center">
                <Lock size={12} /> Tombol aktif pukul {fmtTime(new Date(opensAt).toISOString())}, 15 menit sebelum jam main.
              </p>
            )}
          </>
        )}
      </div>
      {role === 'viewer' && <JoinCta ctx={ctx} />}
      <ShareCard ctx={ctx} />
    </div>
  );
}

function Live({ ctx }: { ctx: Ctx }) {
  const { s, isHost, playerId } = ctx;
  const { run, busy } = useRun();
  const [manual, setManual] = useState(false);
  const cur = currentRound(s);
  const info = formatInfo(s.format);
  // Alur per lapangan: tiap lapangan menampilkan match yang sedang/akan dimainkan di sana.
  const nows = Array.from({ length: s.courts }, (_, c) => courtNow(s, c));
  const onCourt = new Set(nows.flatMap((n) => (n ? [n.match.id] : [])));
  const upcoming = s.rounds
    .filter((r) => !roundDone(r))
    .map((r) => ({ ...r, matches: r.matches.filter((m) => m.status !== 'done' && !onCourt.has(m.id)) }))
    .filter((r) => r.matches.length > 0);
  const playing = new Set(nows.flatMap((n) => (n ? [...n.match.a, ...n.match.b] : [])));
  const waiting = s.players.filter((p) => p.status === 'active' && !playing.has(p.id));
  const liveCount = nows.filter((n) => n && n.match.status === 'live').length;
  // Ronde dijeda: ada match yang di-Finish sebelum skornya tuntas. Ditampilkan di daftar ronde (bukan riwayat)
  // dengan skor & pemain tersimpan, dan bisa dilanjutkan.
  // Multi lapangan: kartu Paused hanya memuat match yang paused; match lain di ronde itu tetap di tempatnya
  // (lapangan, berikutnya, atau riwayat).
  const isPaused = (m: Match) => !!m.paused && m.status === 'done';
  const pausedRounds = s.rounds
    .filter((r) => r.matches.some(isPaused))
    .map((r) => ({ ...r, matches: r.matches.filter(isPaused) }));
  const past = s.rounds
    .filter((r) => roundDone(r))
    .map((r) => ({ ...r, matches: r.matches.filter((m) => !isPaused(m)) }))
    .filter((r) => r.matches.length > 0)
    .reverse();
  const me = playerId ? nextAppearance(s, playerId) : null;
  const meP = s.players.find((p) => p.id === playerId);
  const duties = refereeDuties(s, playerId);
  const nav = useNavigate();
  const resume = (m: Match) =>
    run(async () => {
      await ctx.act({ type: 'resumeMatch', matchId: m.id });
      nav(`/s/${s.slug}/wasit?m=${m.id}`);
    }, 'Ronde di-resume');

  return (
    <div className="lay2 tall3 main-side">
      {meP && (
        <div className="banner banner-lime c1">
          <div>
            {meP.status === 'waitlist' ? (
              <>Kamu di waitlist. Tunggu host menyetujui.</>
            ) : me ? (
              me.inRounds === 0 ? (
                me.blockedBy?.length ? (
                  <>
                    <b>Kamu berikutnya</b> di {courtName(s, me.match.court)}, menunggu {me.blockedBy.map((id) => nameOf(s, id)).join(', ')} selesai.
                  </>
                ) : (
                  <>
                    <b>Kamu main sekarang</b> di {courtName(s, me.match.court)}.
                  </>
                )
              ) : (
                <>
                  Kamu main di <b>ronde {me.round.n}</b> ({me.inRounds} ronde lagi), {courtName(s, me.match.court)}.
                </>
              )
            ) : (
              <>Kamu belum ada di jadwal ronde yang tersusun.</>
            )}
          </div>
        </div>
      )}

      {duties.map((m) => (
        <div key={m.id} className="banner banner-lime c1 row" style={{ gap: 10 }}>
          <Whistle size={18} />
          <span className="grow">
            <b>Kamu ditunjuk jadi wasit</b> di {courtName(s, m.court)}: {teamNames(s, m.a)} vs {teamNames(s, m.b)}.
          </span>
          <Link className="btn btn-dark btn-xs" to={`/s/${s.slug}/wasit?m=${m.id}`}>
            Buka papan wasit
          </Link>
        </div>
      ))}

      {cur ? (
        <section className="stack c1">
          <div className="row-between">
            <div>
              <div className="eyebrow">Sekarang</div>
              <h2>Di lapangan</h2>
            </div>
            <span className="chip">
              {liveCount > 0 && <span className="dot dot-live" />}
              {liveCount}/{s.courts} sedang main
            </span>
          </div>
          {s.courts > 1 && !info.dynamic && <p className="tiny mute">Lapangan yang selesai langsung lanjut ke match berikutnya, tanpa menunggu lapangan lain.</p>}
          {nows.map((n, c) =>
            n ? (
              <MatchCard key={n.match.id} ctx={ctx} m={n.match} roundN={n.round.n} blockedBy={n.blockedBy} />
            ) : (
              <div key={`empty${c}`} className="match done">
                <b className="small">{courtName(s, c)}</b>
                <p className="small mute">
                  {info.dynamic && !info.manual
                    ? 'Selesai. Menunggu lapangan lain, karena susunan berikutnya disusun dari hasil semua lapangan.'
                    : 'Tidak ada match terjadwal di lapangan ini.'}
                </p>
              </div>
            ),
          )}
          {waiting.length > 0 && (
            <div className="small">
              <span className="mute">Menunggu giliran: </span>
              {waiting.map((p) => p.name).join(', ')}
            </div>
          )}
        </section>
      ) : null}

      {!cur && (
        <div className="card card-surface stack center c1">
          <p className="mute small">
            {info.manual
              ? 'Format Custom: susun ronde sendiri.'
              : info.bracket
                ? 'Turnamen selesai. Lihat peringkat, lalu akhiri sesi.'
                : 'Belum ada ronde. Pastikan pemain aktif cukup.'}
          </p>
        </div>
      )}

      {isHost && (
        <div className="row wrap c1">
          {!info.bracket && !info.manual && (
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => ctx.act({ type: 'regenerate' }), 'Ronde mendatang disusun ulang')}>
              <Shuffle size={16} /> Acak ulang
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={() => setManual(true)}>
            <Plus size={16} /> Ronde manual
          </button>
          {cur && !info.dynamic && cur.matches.some((m) => m.status === 'scheduled') && cur.matches.some((m) => m.status !== 'scheduled') && (
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => ctx.act({ type: 'closeRound' }), 'Ronde ditutup')}>
              Tutup ronde
            </button>
          )}
        </div>
      )}

      <div className="stack-lg c2 r13">
      {upcoming.length > 0 || pausedRounds.length > 0 ? (
        <section className="stack">
          <div>
            <div className="eyebrow">Berikutnya</div>
            <h2>
              {upcoming.length} ronde ke depan
              {pausedRounds.length > 0 && <span className="mute"> · {pausedRounds.length} paused</span>}
            </h2>
          </div>
          {pausedRounds.map((r, i) => (
            <UpcomingRound
              key={`p${r.n}`}
              s={s}
              r={r}
              index={i}
              playerId={playerId}
              busy={busy}
              paused
              onResume={(m) => (canScoreMatch(ctx, m) ? resume(m) : undefined)}
              canResume={(m) => canScoreMatch(ctx, m)}
            />
          ))}
          {upcoming.map((r, i) => (
            <UpcomingRound
              key={r.n}
              s={s}
              r={r}
              index={i}
              playerId={playerId}
              busy={busy}
              onPlayNow={
                isHost && !info.bracket && !info.dynamic && r.matches.length === (s.rounds.find((x) => x.n === r.n)?.matches.length ?? 0)
                  ? () => run(() => ctx.act({ type: 'playRoundNow', n: r.n }), `Ronde ${r.n} dimainkan sekarang`)
                  : undefined
              }
            />
          ))}
        </section>
      ) : (
        info.dynamic &&
        !info.manual && (
          <p className="small mute center">
            {info.bracket ? 'Babak berikutnya disusun setelah pemenang diketahui.' : 'Ronde berikutnya disusun setelah ronde ini selesai, berdasarkan hasil.'}
          </p>
        )
      )}

      {past.length > 0 && <History s={s} rounds={past} />}
      </div>
      {isHost && <ManualRound ctx={ctx} open={manual} onClose={() => setManual(false)} />}
    </div>
  );
}

/** Skor tersimpan match paused: set/game + poin game berjalan (mis. "1-0 · 15-0"). */
function pausedScore(s: Session, m: Match): string {
  const st = computeScore(m, s.rules);
  const main = scoreSummary(st, s.rules).replace(/-/g, '–');
  const pts = s.rules.kind !== 'rally' && s.rules.kind !== 'points' && (st.gameA ?? '0') + (st.gameB ?? '0') !== '00' ? ` · ${st.gameA}–${st.gameB}` : '';
  return main + pts;
}

/** Kartu ronde mendatang: tiap lapangan jadi kartu mini dengan avatar, ronde terdekat ditonjolkan. */
function UpcomingRound({
  s,
  r,
  index,
  playerId,
  onPlayNow,
  busy,
  paused,
  onResume,
  canResume,
}: {
  s: Session;
  r: Session['rounds'][number];
  index: number;
  playerId: string | null;
  /** Host: mainkan ronde ini sekarang (lompat ke depan antrean). */
  onPlayNow?: () => void;
  busy?: boolean;
  /** Ronde dijeda: tampilkan skor tersimpan & tombol Lanjutkan per match yang dijeda. */
  paused?: boolean;
  onResume?: (m: Match) => void;
  canResume?: (m: Match) => boolean;
}) {
  const mine = !!playerId && r.matches.some((m) => isMine(m, playerId));
  const restingMe = !!playerId && r.resting.includes(playerId);
  const team = (ids: string[], right?: boolean) => (
    <div className={`up-team${right ? ' right' : ''}`}>
      {ids.map((id) => {
        const p = s.players.find((x) => x.id === id);
        return (
          <div key={id} className={`up-player${id === playerId ? ' me' : ''}`}>
            {!right && <Avatar name={p?.name ?? '?'} gender={p?.gender} id={p?.id} avatar={p?.avatar} photo={p?.photo} />}
            <span className="truncate">{p?.name ?? '?'}</span>
            {right && <Avatar name={p?.name ?? '?'} gender={p?.gender} id={p?.id} avatar={p?.avatar} photo={p?.photo} />}
          </div>
        );
      })}
    </div>
  );
  return (
    <div className={`up-round rise${!paused && index === 0 ? ' next' : ''}${paused ? ' paused' : ''}${mine ? ' mine' : ''}`} style={{ animationDelay: `${index * 60}ms` }}>
      <div className="up-head">
        <span className="up-no num">{r.n}</span>
        <div className="grow">
          <b>Ronde {r.n}</b>
          <div className="tiny mute">
            {paused ? 'Paused · skor & pemain tersimpan, bisa di-resume' : index === 0 ? 'Main setelah ronde ini' : `${index + 1} ronde lagi`}
          </div>
        </div>
        {r.locked && !paused && <Lock size={14} />}
        {paused && <span className="chip chip-warn tiny">Paused</span>}
        {!paused && mine && <span className="chip chip-lime tiny">Kamu main</span>}
        {!paused && restingMe && <span className="chip tiny">Kamu istirahat</span>}
        {!paused && index === 0 && !mine && !restingMe && <span className="chip chip-dark tiny">Berikutnya</span>}
      </div>
      <div className="up-matches">
        {r.matches.map((m) => (
          <div key={m.id} className={`up-match${isMine(m, playerId) ? ' me' : ''}`}>
            <div className="up-court">
              <span className={`up-court-badge ${s.sport}`}>{shortCourt(s, m.court)}</span>
              {m.stage && <span className="tiny mute">{m.stage}</span>}
            </div>
            <div className="up-teams">
              {team(m.a)}
              {paused && (m.events.length > 0 || m.final) ? (
                <span className="up-vs num" style={{ fontWeight: 800, whiteSpace: 'nowrap' }}>
                  {pausedScore(s, m)}
                </span>
              ) : (
                <span className="up-vs">VS</span>
              )}
              {team(m.b, true)}
            </div>
            {paused && m.paused && m.status === 'done' && onResume && canResume?.(m) && (
              <button className="btn btn-primary btn-sm btn-block" disabled={busy} onClick={() => onResume(m)}>
                Resume
              </button>
            )}
          </div>
        ))}
      </div>
      {r.resting.length > 0 && (
        <div className="up-rest">
          <span className="tiny mute">Istirahat</span>
          <div className="up-rest-list">
            {r.resting.map((id) => (
              <span key={id} className={`chip tiny${id === playerId ? ' chip-lime' : ''}`}>
                {nameOf(s, id)}
              </span>
            ))}
          </div>
        </div>
      )}
      {onPlayNow && (
        <button className="btn btn-ghost btn-sm btn-block" disabled={busy} onClick={onPlayNow} title="Lapangan yang belum mulai langsung memainkan ronde ini">
          <Shuffle size={14} /> Mainkan sekarang
        </button>
      )}
    </div>
  );
}

function History({ s, rounds }: { s: Session; rounds: Session['rounds'] }) {
  const team = (ids: string[], win: boolean, right?: boolean) => (
    <span className={`hist-team${right ? ' right' : ''}${win ? ' win' : ''}`}>
      <span className="av-stack">
        {ids.map((id) => {
          const p = s.players.find((x) => x.id === id);
          return <Avatar key={id} name={p?.name ?? '?'} gender={p?.gender} id={p?.id} avatar={p?.avatar} photo={p?.photo} />;
        })}
      </span>
      <span className="truncate">{teamNames(s, ids)}</span>
    </span>
  );
  return (
    <details className="adv card card-tight">
      <summary>
        Riwayat ({rounds.length} ronde) <Chevron size={18} className="chev" />
      </summary>
      <div className="stack" style={{ marginTop: 10 }}>
        {rounds.map((r) => (
          <div key={r.n} className="upcoming">
            <b className="small">Ronde {r.n}</b>
            {r.matches.map((m) => {
              const sc = matchScore(s, m);
              return (
                <div key={m.id} className="hist-line">
                  <span className="court">{shortCourt(s, m.court)}</span>
                  <div className="hist-teams">
                    {team(m.a, sc.winner === 'a')}
                    <b className="num hist-score">
                      {sc.a}–{sc.b}
                      {m.paused && <span className="chip chip-warn tiny">paused</span>}
                    </b>
                    {team(m.b, sc.winner === 'b', true)}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </details>
  );
}

function ManualRound({ ctx, open, onClose }: { ctx: Ctx; open: boolean; onClose: () => void }) {
  const { s } = ctx;
  const size = s.teamSize;
  const blank = () => Array.from({ length: s.courts }, (_, c) => ({ court: c, a: Array(size).fill(''), b: Array(size).fill('') }));
  const [rows, setRows] = useState(blank);
  const { run, busy } = useRun();
  const active = s.players.filter((p) => p.status === 'active');
  const used = new Set(rows.flatMap((r) => [...r.a, ...r.b]).filter(Boolean));
  const set = (ci: number, team: 'a' | 'b', i: number, id: string) =>
    setRows((prev) => prev.map((r, k) => (k === ci ? { ...r, [team]: r[team].map((x: string, j: number) => (j === i ? id : x)) } : r)));
  return (
    <Sheet open={open} onClose={onClose} title="Ronde manual">
      <p className="small mute">Pilih pemain per lapangan. Lapangan yang tidak lengkap dilewati.</p>
      {rows.map((r, ci) => (
        <div key={ci} className="card card-surface card-tight stack" style={{ gap: 8 }}>
          <b className="small">{courtName(s, ci)}</b>
          {(['a', 'b'] as const).map((team) => (
            <div key={team} className="row">
              <span className="tiny mute" style={{ width: 40 }}>
                Tim {team.toUpperCase()}
              </span>
              {r[team].map((id: string, i: number) => (
                <select key={i} className="select" value={id} onChange={(e) => set(ci, team, i, e.target.value)}>
                  <option value="">—</option>
                  {active.map((p) => (
                    <option key={p.id} value={p.id} disabled={used.has(p.id) && p.id !== id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              ))}
            </div>
          ))}
        </div>
      ))}
      <button
        className="btn btn-primary btn-block"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await ctx.act({ type: 'manualRound', matches: rows });
            setRows(blank());
            onClose();
          }, 'Ronde ditambahkan')
        }
      >
        Tambah ronde
      </button>
    </Sheet>
  );
}
