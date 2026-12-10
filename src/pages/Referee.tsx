import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { busyPlayers, courtNow } from '../../shared/engine.ts';
import { requiresWinner } from '../../shared/standings.ts';
import type { Match, Player, Session, Side } from '../../shared/types.ts';
import { api, auth, useHideCourt, useLiveSession } from '../api.ts';
import { Back, Trophy, Whistle } from '../components/Icons.tsx';
import { computeScore, scoreSummary } from '../../shared/scoring.ts';
import { createPortal } from 'react-dom';
import { ScoreBoard } from '../components/ScoreBoard.tsx';
import { fireworks } from '../components/Fireworks.tsx';
import { MatchCourt } from '../components/MatchCourt.tsx';
import { Avatar, Brand, CourtToggle, Loader, useToast } from '../components/ui.tsx';
import { courtName, teamNames } from './session/helpers.ts';

type Act = { type: string; matchId: string; side?: Side; target?: number; early?: boolean };

/** Terapkan aksi yang belum terkirim di atas data server (tampilan instan & offline). */
function applyPending(m: Match, pending: Act[]): Match {
  const x: Match = { ...m, events: m.events.slice() };
  for (const a of pending) {
    if (a.matchId !== m.id) continue;
    if (a.type === 'point' && a.side) x.events.push(a.side);
    if (a.type === 'minus' && a.side) {
      const i = x.events.lastIndexOf(a.side);
      if (i >= 0) x.events.splice(i, 1);
    }
    if (a.type === 'undo') x.events.pop();
    if (a.type === 'reset') {
      x.events = [];
      x.final = undefined;
      x.target = undefined;
    }
    if (a.type === 'target') x.target = a.target;
    if (a.type === 'server') x.server = a.side;
    if (a.type === 'swap') x.swapped = !x.swapped;
    if (a.type === 'finishMatch') x.status = 'done';
  }
  return x;
}

function pickMatch(s: Session, matchId: string | null, court: number): Match | undefined {
  if (matchId) {
    const m = s.rounds.flatMap((r) => r.matches).find((x) => x.id === matchId);
    if (m && m.status !== 'done') return m;
  }
  // Alur per lapangan: match yang sedang/akan dimainkan di lapangan ini.
  return courtNow(s, court)?.match;
}

export function Referee() {
  const [hideCourt, setHideCourt] = useHideCourt();
  const focus = useFocusMode();
  const { slug = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const key = params.get('key');
  if (key) auth.setRefKey(slug, key);
  const live = useLiveSession(slug);
  const toast = useToast();
  const nav = useNavigate();
  const queueKey = `mwc.q.${slug}`;
  // Antrean aksi: ref = sumber kebenaran (sinkron), state = untuk render. Disimpan di HP agar aman saat offline.
  const queue = useRef<Act[]>(
    (() => {
      try {
        return JSON.parse(localStorage.getItem(queueKey) ?? '[]') as Act[];
      } catch {
        return [];
      }
    })(),
  );
  const [pending, setPending] = useState<Act[]>(queue.current);
  const [offline, setOffline] = useState(false);
  const sending = useRef(false);
  const [court, setCourt] = useState(0);
  const { setLocal } = live;
  // Popup skor akhir setelah Finish (skor tuntas). sent = sudah tersimpan di server.
  const [final, setFinal] = useState<FinalInfo | null>(null);
  const [leaving, setLeaving] = useState(false);

  const sync = useCallback(() => {
    try {
      localStorage.setItem(queueKey, JSON.stringify(queue.current));
    } catch {
      /* abaikan */
    }
    setPending(queue.current.slice());
  }, [queueKey]);

  const flush = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (queue.current.length) {
        const next = queue.current[0];
        try {
          const r = await api.action(slug, next as unknown as Record<string, unknown>);
          queue.current.shift();
          sync();
          setLocal(r.session);
          setOffline(false);
        } catch (e) {
          const msg = (e as Error).message;
          if (msg.includes('koneksi')) {
            setOffline(true);
            break;
          }
          queue.current.shift();
          sync();
          toast(msg, true);
        }
      }
    } finally {
      sending.current = false;
    }
  }, [slug, sync, setLocal, toast]);

  useEffect(() => {
    flush();
    const t = setInterval(() => queue.current.length && flush(), 3000);
    return () => clearInterval(t);
  }, [flush]);

  // Kembali ke halaman sesi, tab Lapangan (ronde). Pakai riwayat bila datang dari sana agar tidak menumpuk halaman.
  const backToRounds = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) nav(-1);
    else nav(`/s/${slug}`, { replace: true });
  };

  /** Tunggu antrean skor terkirim ke server (maks ~8 detik). false = belum terkirim (offline). */
  const waitSent = () =>
    new Promise<boolean>((res) => {
      const t0 = Date.now();
      const tick = () => {
        if (!queue.current.length) res(true);
        else if (Date.now() - t0 > 8000) res(false);
        else {
          if (!sending.current) flush();
          setTimeout(tick, 150);
        }
      };
      tick();
    });

  const s = live.session;
  const base = useMemo(() => (s ? pickMatch(s, params.get('m'), court) : undefined), [s, params, court]);
  useEffect(() => {
    if (base) setCourt(base.court);
  }, [base?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (live.error && !s)
    return (
      <div className="app">
        <div className="card stack center">
          <p>{live.error}</p>
          <Link to="/" className="btn btn-primary">
            Beranda
          </Link>
        </div>
      </div>
    );
  if (!s) return <Loader text="Membuka papan wasit…" />;

  const m = base ? applyPending(base, pending) : undefined;
  // Host / link wasit, atau pemain yang ditunjuk host jadi wasit match ini.
  const canScore = live.role === 'host' || live.role === 'referee' || (!!live.playerId && !!base && base.referee === live.playerId);
  const busy = base ? busyPlayers(s, base) : [];
  const push = (a: Act) => {
    queue.current.push(a);
    sync();
    flush();
  };

  const roundN = m ? s?.rounds.find((r) => r.matches.some((x) => x.id === m.id))?.n : undefined;
  const board = m ? (
      <ScoreBoard
        sport={s.sport}
        rules={s.rules}
        match={m}
        namesA={teamNames(s, m.a)}
        namesB={teamNames(s, m.b)}
        readOnly={!canScore || m.status === 'done' || (busy.length > 0 && m.events.length === 0)}
        requireWinner={requiresWinner(s)}
        onPoint={(side) => push({ type: 'point', matchId: m.id, side })}
        onMinus={(side) => push({ type: 'minus', matchId: m.id, side })}
        onUndo={() => push({ type: 'undo', matchId: m.id })}
        onServer={(side) => push({ type: 'server', matchId: m.id, side })}
        onSwap={() => push({ type: 'swap', matchId: m.id })}
        onReset={() => push({ type: 'reset', matchId: m.id })}
        onTarget={(target) => push({ type: 'target', matchId: m.id, target })}
        onFinishEarly={async () => {
          // Skor belum tuntas: ronde jadi Paused, lalu kembali ke daftar ronde.
          push({ type: 'finishMatch', matchId: m.id, early: true });
          setLeaving(true);
          const ok = await waitSent();
          setLeaving(false);
          if (ok) {
            toast('Ronde paused. Bisa di-Resume dari tab Lapangan.');
            backToRounds();
          } else toast('Belum terkirim (offline). Skor aman di HP, dikirim otomatis saat online.', true);
        }}
        onFinish={async () => {
          // Skor tuntas: popup skor akhir + kembang api, lalu kembali ke daftar ronde.
          const st = computeScore(m, s.rules, { requireWinner: requiresWinner(s) });
          push({ type: 'finishMatch', matchId: m.id });
          setFinal({
            court: courtName(s, m.court),
            round: roundN,
            namesA: teamNames(s, m.a),
            namesB: teamNames(s, m.b),
            playersA: m.a.map((id) => s.players.find((p) => p.id === id)).filter((p): p is Player => !!p),
            playersB: m.b.map((id) => s.players.find((p) => p.id === id)).filter((p): p is Player => !!p),
            a: st.a,
            b: st.b,
            detail: s.rules.kind === 'sets' || s.rules.kind === 'games' ? scoreSummary(st, s.rules).replace(/-/g, '–') : '',
            winner: st.winner === 'a' || st.winner === 'b' ? st.winner : null,
            sent: false,
          });
          fireworks();
          const ok = await waitSent();
          setFinal((f) => (f ? { ...f, sent: ok } : f));
          if (!ok) toast('Belum terkirim (offline). Skor aman di HP, dikirim otomatis saat online.', true);
        }}
      />
  ) : null;

  const popup = final && (
    <FinalScore
      f={final}
      onClose={() => {
        setFinal(null);
        if (final.sent) backToRounds();
      }}
    />
  );
  const leavingOverlay = leaving && createPortal(<div className="final-scrim"><div className="final-card"><p className="small">Menyimpan skor…</p></div></div>, document.body);

  // Mode fokus layar penuh: hanya skor besar, tombol aksi & wasit suara.
  if (focus.on && m && board && s?.status === 'running')
    return (
      <div className="ref-focus">
        {popup}
        {leavingOverlay}
        <div className="ref-focus-bar">
          <span>
            <b>{courtName(s, m.court)}</b>
            <span className="mute">
              {roundN ? ` · Ronde ${roundN}` : ''}
              {m.stage ? ` · ${m.stage}` : ''}
            </span>
          </span>
          {offline && <span className="chip chip-warn tiny">Offline</span>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={focus.exit}>
            Keluar layar penuh ✕
          </button>
        </div>
        {board}
      </div>
    );

  return (
    <div className="app stack">
      {popup}
      {leavingOverlay}
      <div className="topbar">
        <Brand sub={canScore ? 'Mode wasit' : 'Lihat skor'} />
        {offline && <span className="chip chip-warn tiny">Offline · skor disimpan di HP</span>}
        {!offline && pending.length > 0 && <span className="chip tiny">Mengirim {pending.length}…</span>}
      </div>
      <div className="row">
        <button type="button" className="icon-btn" aria-label="Kembali ke ronde" onClick={backToRounds}>
          <Back size={18} />
        </button>
        <div className="grow">
          <div className="tiny mute">{s.name}</div>
          <h2>Papan skor</h2>
        </div>
        {m && s.status === 'running' && (
          <button type="button" className="btn btn-dark btn-sm" onClick={focus.enter} title="Tampilkan skor & wasit suara saja, layar penuh">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
            Layar penuh
          </button>
        )}
      </div>

      {s.courts > 1 && (
        <div className="seg">
          {Array.from({ length: s.courts }, (_, i) => (
            <button
              key={i}
              className={court === i ? 'on' : ''}
              onClick={() => {
                setCourt(i);
                const next = new URLSearchParams(params);
                next.delete('m');
                setParams(next, { replace: true });
              }}
            >
              {courtName(s, i)}
            </button>
          ))}
        </div>
      )}

      {!canScore && (
        <div className="banner banner-warn">
          <Whistle size={18} />
          <span>
            Kamu belum ditunjuk sebagai wasit {m ? 'match ini' : ''}. Minta host menunjukmu (tombol "Jadikan wasit"), minta <b>link wasit</b>, atau pakai{' '}
            <Link to={`/wasit-lokal?sport=${s.sport}`}>papan skor lokal</Link>.
          </span>
        </div>
      )}

      {s.status !== 'running' ? (
        <div className="card card-surface center small mute">{s.status === 'draft' ? 'Sesi belum dimulai.' : 'Sesi sudah selesai.'}</div>
      ) : !m ? (
        <div className="card card-surface center small mute">Tidak ada match terjadwal di {courtName(s, court)}.</div>
      ) : (
        <>
          <div className="row-between small">
            <span>
              <b>{courtName(s, m.court)}</b>
              <span className="mute">
                {' '}
                · Ronde {s.rounds.find((r) => r.matches.some((x) => x.id === m.id))?.n}
                {m.stage ? ` · ${m.stage}` : ''}
              </span>
            </span>
            <CourtToggle hidden={hideCourt} onChange={setHideCourt} />
          </div>
          {busy.length > 0 && m.status === 'scheduled' && m.events.length === 0 && (
            <div className="banner banner-warn">
              <span>
                <b>Belum bisa mulai.</b> {[...new Set(busy)].map((id) => s.players.find((p) => p.id === id)?.name).join(', ')} masih punya match di ronde
                sebelumnya. Tunggu selesai dulu.
              </span>
            </div>
          )}
          {!hideCourt && (
            <div className="court-stage">
              <MatchCourt s={s} m={m} />
            </div>
          )}
          {board}
          {m.status === 'done' && (
            <button className="btn btn-dark btn-block" onClick={() => nav(`/s/${slug}`)}>
              Kembali ke lapangan
            </button>
          )}
        </>
      )}
      <p className="tiny mute center">Ketuk angka atau tombol + untuk menambah poin. Skor tersinkron ke semua HP secara live.</p>
    </div>
  );
}

/**
 * Mode fokus wasit: layar penuh browser (bila didukung; Safari iPhone tidak, tampilan fokus tetap
 * jalan) + layar tidak mati sendiri. Keluar otomatis saat pengguna keluar dari layar penuh.
 */
function useFocusMode() {
  const [on, setOn] = useState(false);
  const lock = useRef<{ release(): Promise<void> } | null>(null);
  const enter = useCallback(() => {
    setOn(true);
    window.scrollTo(0, 0);
    document.documentElement.requestFullscreen?.().catch(() => {});
    (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock
      ?.request('screen')
      .then((l) => (lock.current = l))
      .catch(() => {});
  }, []);
  const exit = useCallback(() => {
    setOn(false);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    lock.current?.release().catch(() => {});
    lock.current = null;
  }, []);
  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) {
        setOn(false);
        lock.current?.release().catch(() => {});
        lock.current = null;
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  return { on, enter, exit };
}

interface FinalInfo {
  court: string;
  round?: number;
  namesA: string;
  namesB: string;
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
function FinalScore({ f, onClose }: { f: FinalInfo; onClose: () => void }) {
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
  const faces = (ps: Player[]) => (
    <span className="av-stack">
      {ps.map((p) => (
        <Avatar key={p.id} name={p.name} gender={p.gender} id={p.id} avatar={p.avatar} />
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
        {winners.length > 0 ? (
          <div className="final-winner">
            <span className="final-win-faces">
              {winners.map((p) => (
                <Avatar key={p.id} name={p.name} gender={p.gender} id={p.id} avatar={p.avatar} />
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
          {f.sent ? `Kembali ke ronde (${left})` : 'Menyimpan skor…'}
        </button>
      </div>
    </div>,
    document.body,
  );
}
