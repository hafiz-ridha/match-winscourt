import { groupTables } from '../../../shared/engine.ts';
import { formatInfo } from '../../../shared/formats.ts';
import { clubTotals, playerStandings, teamStandings, unitsOf } from '../../../shared/standings.ts';
import type { Session, Standing } from '../../../shared/types.ts';
import { useEffect, useState } from 'react';
import { Download, Lock, Share, Trophy } from '../../components/Icons.tsx';
import { Medal } from '../../components/Medal.tsx';
import { Avatar, useToast } from '../../components/ui.tsx';
import { playerImage } from '../../components/ChibiHead.tsx';
import { avatarOf } from '../../../shared/avatars.ts';
import { drawRankImage, rankFileName } from './rankImage.ts';
import { podiumFileName, podiumImage, type Ctx } from './helpers.ts';
import { championText, podiumFaces, podiumOf } from './podium.ts';

/** Pemain di balik satu baris peringkat: pemain itu sendiri, atau anggota tim (peringkat tim). */
export function membersOf(s: Session | undefined, id: string) {
  if (!s) return [];
  const p = s.players.find((x) => x.id === id);
  if (p) return [p];
  const u = unitsOf(s).find((x) => x.id === id);
  return (u?.members ?? []).map((m) => s.players.find((x) => x.id === m)).filter((x) => !!x);
}

export function StandingsTable({
  list,
  mine,
  showComp,
  title,
  s,
}: {
  list: Standing[];
  mine?: string | null;
  showComp: boolean;
  title?: string;
  /** Untuk menampilkan avatar pemain. */
  s?: Session;
}) {
  const hasBonus = list.some((x) => x.bonus > 0);
  return (
    <div className="card card-tight">
      {title && <h3 style={{ marginBottom: 6 }}>{title}</h3>}
      <table className="table">
        <thead>
          <tr>
            <th style={{ textAlign: 'center' }}>#</th>
            <th>Nama</th>
            <th title="Main">M</th>
            <th title="Menang-Seri-Kalah">M-S-K</th>
            <th title="Poin dicetak">Poin</th>
            {hasBonus && <th title="Bonus lapangan atas">Bonus</th>}
            {showComp && <th title="Kompensasi">+M</th>}
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {list.map((x, i) => (
            <tr key={x.id} className={`${i === 0 && x.played > 0 ? 'top1' : ''}${x.id === mine ? ' mine' : ''}`}>
              <td className="rank">
                <span className="rank-cell">
                  {i < 3 && x.played > 0 ? <Medal rank={(i + 1) as 1 | 2 | 3} /> : <span className="rank-num num">{i + 1}</span>}
                </span>
              </td>
              <td>
                <span className="rank-name">
                  {membersOf(s, x.id).length > 0 && (
                    <span className="av-stack">
                      {membersOf(s, x.id).map((p) => (
                        <Avatar key={p.id} name={p.name} gender={p.gender} id={p.id} avatar={p.avatar} photo={p.photo} />
                      ))}
                    </span>
                  )}
                  <span className="truncate" style={{ maxWidth: 130 }}>
                    {x.name}
                  </span>
                  {x.guest && <span className="chip tiny">Tamu</span>}
                </span>
              </td>
              <td>{x.played}</td>
              <td className="tiny">
                {x.won}-{x.draw}-{x.lost}
              </td>
              <td>{x.pf}</td>
              {hasBonus && <td>{x.bonus}</td>}
              {showComp && <td className="mute">{x.comp ? `+${x.comp}` : '–'}</td>}
              <td className="total">{x.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Tombol bagikan gambar. Gambar dibuat lebih dulu di latar, supaya saat tombol diketuk
 * menu share langsung terbuka (iPhone hanya mengizinkan share tepat setelah ketukan).
 */
function PreparedShare({
  sig,
  make,
  fileName,
  label,
  shareTitle,
  done,
  primary,
  icon,
}: {
  sig: string;
  make: () => Promise<Blob | null>;
  fileName: string;
  label: string;
  shareTitle: string;
  done: string;
  primary?: boolean;
  icon?: React.ReactNode;
}) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => {
    let alive = true;
    setFile(null);
    (async () => {
      try {
        await (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
      } catch {
        /* lanjut */
      }
      const b = await make().catch(() => null);
      if (alive && b) setFile(new File([b], fileName, { type: 'image/png' }));
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const download = () => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  const share = async () => {
    if (!file) return;
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: shareTitle, text: `${shareTitle} · match.wins-court.com` });
      } catch {
        /* dibatalkan */
      }
    } else {
      download();
      toast(done);
    }
  };
  return (
    <div className="row">
      <button className={`btn ${primary ? 'btn-primary' : 'btn-dark'} grow`} disabled={!file} onClick={share}>
        {icon ?? <Share size={18} />} {label}
      </button>
      <button className="btn btn-ghost" disabled={!file} onClick={download} aria-label={`Unduh: ${label}`} title="Unduh gambar">
        <Download size={18} />
      </button>
    </div>
  );
}

const canvasBlob = (c: HTMLCanvasElement) => new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));

function ShareRank({ s, list, title }: { s: Session; list: Standing[]; title: string }) {
  const sig =
    title +
    s.name +
    JSON.stringify(list.map((x) => [x.name, x.played, x.won, x.draw, x.lost, x.total, membersOf(s, x.id).map((p) => `${p.gender}${p.avatar ?? ''}${p.photo ?? ''}`)]));
  return (
    <PreparedShare
      sig={sig}
      fileName={rankFileName(s)}
      label="Bagikan peringkat"
      shareTitle={`Peringkat ${s.name}`}
      done="Gambar peringkat diunduh"
      make={async () => {
        // Avatar tiap baris (pemain, atau anggota tim) digambar ke kanvas.
        const faces = new Map<string, CanvasImageSource[]>();
        await Promise.all(
          list.slice(0, 24).map(async (x) => {
            try {
              const ps = membersOf(s, x.id);
              faces.set(x.id, await Promise.all(ps.map((p) => playerImage({ photo: p.photo, gender: p.gender, index: avatarOf(p) }, 160))));
            } catch {
              /* tanpa avatar */
            }
          }),
        );
        return canvasBlob(drawRankImage(s, list, title, faces));
      }}
    />
  );
}

/** Bagikan juara 1–3 (tangga podium + avatar) kapan saja, juga saat sesi masih berjalan. */
function SharePodium({ s }: { s: Session }) {
  const pod = podiumOf(s);
  if (!pod.list.length) return null;
  const sig =
    s.status +
    s.name +
    JSON.stringify(pod) +
    JSON.stringify(playerStandings(s).slice(3, 7).map((x) => [x.name, x.total, x.won])) +
    JSON.stringify(pod.list.flatMap((e) => podiumFaces(e)).map((id) => s.players.find((p) => p.id === id)).map((p) => `${p?.gender}${p?.avatar ?? ''}${p?.photo ?? ''}`));
  return (
    <PreparedShare
      sig={sig}
      primary
      icon={<Trophy size={18} />}
      fileName={podiumFileName(s)}
      label={s.status === 'finished' ? 'Bagikan juara 1–3' : 'Bagikan juara sementara 1–3'}
      shareTitle={`${s.name} · Juara: ${championText(pod)}`}
      done="Gambar juara diunduh"
      make={() => podiumImage(s)}
    />
  );
}

function Bracket({ s }: { s: Session }) {
  const units = new Map(unitsOf(s).map((u) => [u.id, u.name]));
  const ko = (s.bracket?.matches ?? []).filter((m) => !m.stage.startsWith('Grup'));
  const stages = [...new Set(ko.map((m) => m.stage))];
  if (!stages.length) return null;
  return (
    <div className="card card-tight stack">
      <h3>Bagan gugur</h3>
      {stages.map((st) => (
        <div key={st} className="upcoming">
          <b className="small">{st}</b>
          {ko
            .filter((m) => m.stage === st)
            .map((m) => (
              <div key={m.id} className="line">
                <span className="grow">
                  <span style={m.winner && m.winner === m.unitA ? { fontWeight: 700, color: 'var(--lime-deep)' } : undefined}>{m.unitA ? units.get(m.unitA) : '—'}</span>
                  <span className="mute"> vs </span>
                  <span style={m.winner && m.winner === m.unitB ? { fontWeight: 700, color: 'var(--lime-deep)' } : undefined}>
                    {m.unitB ? units.get(m.unitB) : m.unitA ? 'bye' : '—'}
                  </span>
                </span>
                {m.winner && <Trophy size={14} />}
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}

export function RankTab({ ctx }: { ctx: Ctx }) {
  const { s, isHost, playerId } = ctx;
  const info = formatInfo(s.format);
  const hidden = s.settings.hideLeaderboard && !isHost && s.status !== 'finished';
  if (hidden)
    return (
      <div className="card stack center">
        <Lock size={28} style={{ margin: '0 auto', color: 'var(--mute)' }} />
        <h3>Peringkat disembunyikan</h3>
        <p className="small mute">Host menyembunyikan peringkat. Hasil akan muncul setelah sesi selesai.</p>
      </div>
    );
  const players = playerStandings(s);
  const clubs = info.clubs ? clubTotals(s) : null;
  const shareTeams = info.fixedPairs && s.teamSize === 2;
  return (
    <div className="stack-lg rank-tab">
      <div className="stack" style={{ gap: 8 }}>
        <SharePodium s={s} />
        <ShareRank s={s} list={shareTeams ? teamStandings(s) : players} title={shareTeams ? 'Peringkat tim' : ''} />
      </div>
      {s.settings.hideLeaderboard && isHost && <div className="banner banner-warn">Peringkat disembunyikan dari pemain sampai sesi selesai.</div>}
      {clubs && (
        <div className="card hero stack">
          <div className="eyebrow">Club vs Club</div>
          <div className="row-between">
            <div>
              <div className="small mute">Klub A</div>
              <div className="bignum" style={{ fontSize: 48 }}>
                {clubs.A}
              </div>
              <div className="tiny mute">{clubs.winsA} kemenangan</div>
            </div>
            <span className="mute">vs</span>
            <div style={{ textAlign: 'right' }}>
              <div className="small mute">Klub B</div>
              <div className="bignum" style={{ fontSize: 48 }}>
                {clubs.B}
              </div>
              <div className="tiny mute">{clubs.winsB} kemenangan</div>
            </div>
          </div>
        </div>
      )}
      {s.format === 'group_ko' &&
        groupTables(s).map((g) => {
          const names = new Map(unitsOf(s).map((u) => [u.id, u.name]));
          return (
            <div key={g.name} className="card card-tight">
              <h3 style={{ marginBottom: 6 }}>{g.name}</h3>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'center' }}>#</th>
                    <th>Tim</th>
                    <th>Menang</th>
                    <th>Selisih</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r, i) => (
                    <tr key={r.id} className={i < 2 ? 'top1' : ''}>
                      <td className="rank">{i + 1}</td>
                      <td>{names.get(r.id)}</td>
                      <td>{r.won}</td>
                      <td>{r.diff > 0 ? `+${r.diff}` : r.diff}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      {info.bracket && <Bracket s={s} />}
      {info.fixedPairs && s.teamSize === 2 && <StandingsTable s={s} title="Peringkat tim" list={teamStandings(s)} showComp={false} />}
      <StandingsTable s={s} title={info.fixedPairs ? 'Peringkat individu' : undefined} list={players} mine={playerId} showComp={s.settings.compensation} />
      <p className="tiny mute">
        Urutan: {s.settings.sortBy === 'wins' ? 'menang' : 'total poin'} → menang → selisih poin → poin dicetak.
        {s.settings.compensation && ' +M = kompensasi untuk pemain yang main lebih sedikit.'}
      </p>
    </div>
  );
}
