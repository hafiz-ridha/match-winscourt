import { useEffect, useMemo, useRef, useState } from 'react';
import { courtNow } from '../../shared/engine.ts';
import { formatInfo } from '../../shared/formats.ts';
import { autoServer, scoreCallout } from '../../shared/scoring.ts';
import { matchScore, playerStandings } from '../../shared/standings.ts';
import type { Match, Session, Side } from '../../shared/types.ts';
import { useNow } from '../api.ts';
import { Ball, Shuttle } from '../components/Icons.tsx';
import { Medal } from '../components/Medal.tsx';
import { Confetti } from '../components/ui.tsx';
import { courtName, nameOf } from './session/helpers.ts';

/** Berapa lama layar pemenang tampil setelah match selesai. */
const WIN_MS = 15_000;
/** Berapa lama banner "GAME" tampil setelah satu game padel selesai. */
const GAME_MS = 4_000;

/**
 * Layar Tayang satu lapangan: papan skor raksasa untuk tablet / TV / proyektor di pinggir lapangan.
 * Mengikuti skor yang dihitung wasit di HP secara langsung (SSE), menampilkan servis, label
 * MATCH POINT / DEUCE / GAME POINT, jeda antar game, layar pemenang, lalu match berikutnya & klasemen.
 */
export function CourtDisplay({ s, court }: { s: Session; court: number }) {
  const now = useNow(1000);
  const cur = courtNow(s, court);
  // Match yang baru saja selesai di lapangan ini → layar pemenang sebentar.
  const justDone = useMemo(() => {
    const done = s.rounds
      .flatMap((r) => r.matches.map((m) => ({ m, n: r.n })))
      .filter((x) => x.m.court === court && x.m.status === 'done' && x.m.endedAt)
      .sort((a, b) => (b.m.endedAt ?? 0) - (a.m.endedAt ?? 0))[0];
    return done && now - (done.m.endedAt ?? 0) < WIN_MS ? done : null;
  }, [s, court, now]);

  return (
    <div className="cd">
      <header className="cd-top">
        <div className="cd-court">
          <span className="cd-dot" />
          {courtName(s, court)}
        </div>
        <div className="cd-session">
          {s.name} · {formatInfo(s.format).name}
          {cur ? ` · Ronde ${cur.round.n}` : ''}
          {cur?.match.stage ? ` · ${cur.match.stage}` : ''}
        </div>
        <div className="cd-clock num">{new Date(now).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</div>
      </header>

      {justDone ? (
        <WinnerView s={s} m={justDone.m} />
      ) : cur && (cur.match.status === 'live' || cur.match.events.length > 0) ? (
        <LiveView s={s} m={cur.match} />
      ) : cur ? (
        <UpNext s={s} m={cur.match} waiting={cur.blockedBy.map((id) => nameOf(s, id))} />
      ) : (
        <IdleView s={s} />
      )}

      <footer className="cd-foot">
        <span>
          match<span style={{ color: 'var(--lime)' }}>.wins-court.com</span>
        </span>
        <span className="cd-hint">Ketuk layar untuk layar penuh</span>
      </footer>
    </div>
  );
}

function Team({ s, ids, side, serving, score, sub, flash, highlight }: { s: Session; ids: string[]; side: Side; serving: boolean; score: number | string; sub?: string; flash: number; highlight: boolean }) {
  return (
    <section className={`cd-team ${side}${serving ? ' serving' : ''}${highlight ? ' hot' : ''}`}>
      <div className="cd-names">
        {ids.map((id) => (
          <div key={id} className="cd-name">
            {nameOf(s, id)}
          </div>
        ))}
      </div>
      <div key={flash} className="cd-score num">
        {score}
      </div>
      {sub && <div className="cd-sub num">{sub}</div>}
      <div className="cd-serve" aria-hidden={!serving}>
        {serving && (
          <>
            {s.sport === 'padel' ? <Ball size={26} /> : <Shuttle size={28} />} SERVIS
          </>
        )}
      </div>
    </section>
  );
}

function LiveView({ s, m }: { s: Session; m: Match }) {
  const sc = matchScore(s, m);
  const server: Side = s.rules.kind === 'points' ? autoServer(m, s.rules) : (m.server ?? 'a');
  const call = scoreCallout(sc, s.rules);
  const gamesBased = s.rules.kind === 'games' || s.rules.kind === 'sets';
  // Jeda antar game (padel): banner "GAME" sebentar setiap kali jumlah game bertambah.
  const games = gamesBased ? (sc.setGamesA ?? sc.a) + (sc.setGamesB ?? sc.b) + sc.sets.length * 100 : 0;
  const prev = useRef(games);
  const [gameBanner, setGameBanner] = useState<{ side: Side; at: number } | null>(null);
  useEffect(() => {
    if (gamesBased && games > prev.current && m.events.length) {
      const last = m.events[m.events.length - 1];
      setGameBanner({ side: last, at: Date.now() });
      const t = setTimeout(() => setGameBanner(null), GAME_MS);
      prev.current = games;
      return () => clearTimeout(t);
    }
    prev.current = games;
  }, [games, gamesBased, m.events]);

  // Sisi tampil mengikuti "Tukar sisi" wasit.
  const left: Side = m.swapped ? 'b' : 'a';
  const right: Side = left === 'a' ? 'b' : 'a';
  const scoreOf = (x: Side) => (x === 'a' ? sc.a : sc.b);
  const subOf = (x: Side) => {
    if (s.rules.kind === 'sets') return `Game ${x === 'a' ? (sc.setGamesA ?? 0) : (sc.setGamesB ?? 0)} · Poin ${x === 'a' ? (sc.gameA ?? '0') : (sc.gameB ?? '0')}`;
    if (s.rules.kind === 'games') return `Poin ${x === 'a' ? (sc.gameA ?? '0') : (sc.gameB ?? '0')}`;
    return undefined;
  };
  const total = m.events.length;
  return (
    <main className="cd-live">
      <Team s={s} ids={m[left]} side={left} serving={server === left} score={scoreOf(left)} sub={subOf(left)} flash={total} highlight={call?.side === left} />
      <div className="cd-mid">
        {s.rules.kind === 'sets' && sc.sets.length > 0 && (
          <div className="cd-sets num">
            {sc.sets.map(([x, y], i) => (
              <span key={i}>{left === 'a' ? `${x}-${y}` : `${y}-${x}`}</span>
            ))}
          </div>
        )}
        <div className="cd-vs">{gamesBased ? 'GAME' : s.rules.kind === 'rally' ? `${sc.target}` : 'VS'}</div>
        {s.rules.kind === 'rally' && <div className="cd-target">target</div>}
      </div>
      <Team s={s} ids={m[right]} side={right} serving={server === right} score={scoreOf(right)} sub={subOf(right)} flash={total} highlight={call?.side === right} />

      {gameBanner ? (
        <div className="cd-call game">GAME · {m[gameBanner.side].map((id) => nameOf(s, id)).join(' & ')}</div>
      ) : call ? (
        <div className={`cd-call ${call.label === 'MATCH POINT' ? 'match' : call.label === 'DEUCE' || call.label === 'GOLDEN POINT' ? 'deuce' : 'game'}`}>{call.label}</div>
      ) : null}
    </main>
  );
}

function WinnerView({ s, m }: { s: Session; m: Match }) {
  const sc = matchScore(s, m);
  const win = sc.winner === 'a' || sc.winner === 'b' ? sc.winner : null;
  const lose: Side | null = win ? (win === 'a' ? 'b' : 'a') : null;
  return (
    <main className="cd-win">
      <Confetti run />
      {win ? (
        <>
          <Medal rank={1} size={110} />
          <div className="cd-win-label">PEMENANG</div>
          <div className="cd-win-names">{m[win].map((id) => nameOf(s, id)).join(' & ')}</div>
          <div className="cd-win-score num">
            {win === 'a' ? sc.a : sc.b} – {win === 'a' ? sc.b : sc.a}
          </div>
          {lose && <div className="cd-win-vs">vs {m[lose].map((id) => nameOf(s, id)).join(' & ')}</div>}
        </>
      ) : (
        <>
          <div className="cd-win-label">SERI</div>
          <div className="cd-win-score num">
            {sc.a} – {sc.b}
          </div>
        </>
      )}
    </main>
  );
}

function UpNext({ s, m, waiting }: { s: Session; m: Match; waiting: string[] }) {
  return (
    <main className="cd-next">
      <div className="cd-next-label">BERIKUTNYA DI {courtName(s, m.court).toUpperCase()}</div>
      <div className="cd-next-teams">
        <div>{m.a.map((id) => nameOf(s, id)).join(' & ')}</div>
        <span>vs</span>
        <div>{m.b.map((id) => nameOf(s, id)).join(' & ')}</div>
      </div>
      <div className="cd-next-wait">{waiting.length ? `Menunggu ${waiting.join(', ')} selesai main` : 'Silakan masuk lapangan'}</div>
      <Standings s={s} />
    </main>
  );
}

function IdleView({ s }: { s: Session }) {
  return (
    <main className="cd-next">
      <div className="cd-next-label">{s.status === 'draft' ? 'SEBENTAR LAGI MULAI' : s.status === 'finished' ? 'SESI SELESAI' : 'LAPANGAN KOSONG'}</div>
      <Standings s={s} />
    </main>
  );
}

function Standings({ s }: { s: Session }) {
  const hide = s.settings.hideLeaderboard && s.status !== 'finished';
  const top = playerStandings(s)
    .filter((x) => x.played > 0)
    .slice(0, 5);
  if (hide || !top.length) return null;
  return (
    <div className="cd-rank">
      <div className="cd-rank-title">Klasemen</div>
      {top.map((x, i) => (
        <div key={x.id} className="cd-rank-row">
          <span className="cd-rank-no">{i < 3 ? <Medal rank={(i + 1) as 1 | 2 | 3} size={34} /> : i + 1}</span>
          <span className="cd-rank-name">{x.name}</span>
          <b className="num">{s.settings.sortBy === 'wins' ? `${x.won} menang` : x.total}</b>
        </div>
      ))}
    </div>
  );
}
