import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, auth, type SessionSummary } from '../api.ts';
import { playerStandings } from '../../shared/standings.ts';
import {
  assessQuality,
  calibMaps,
  camApply,
  camInvert,
  camRebase,
  classifyAll,
  courtLines,
  detectHits,
  frameDt,
  nearestPlayer,
  newHitId,
  SHOT_TYPES,
  shotLabel,
  smoothCourt,
  summarize,
  swapSlots,
  trackPlayers,
  trackShuttle,
  COURTS,
  type Anchor,
  type Calib,
  type CalibRef,
  type FrameObs,
  type Pt,
  type Quad,
  type Quality,
  type Sport,
} from '../analysis/core.ts';
import { DEFAULT_STYLE, drawExportFrame, speedsOf, drawMiniCourt, drawOverlay, exportVideo, frameAt, PLAYER_COLORS, recorderMime, type ExportStyle, type Ranking, type Result } from '../analysis/render.ts';
import { exportMp4, mp4Codec, type Mp4Info } from '../analysis/mp4.ts';
import { drawVarFrame, pickVarHit, varPlan } from '../analysis/var.ts';
import { detectFps, downloadHeavy, farTileCount, FrameProcessor, heavyReady, loadEngine, removeHeavy, seek, type Engine } from '../analysis/vision.ts';
import { audioOnsets } from '../analysis/audio.ts';
import { Back, Ball, Download, Info, Share, Shuttle, Swap } from '../components/Icons.tsx';
import { Brand, Loader, Seg, Switch, useToast } from '../components/ui.tsx';
import { LoginCard } from './Home.tsx';

/** Frame per detik yang dianalisis: 15 (normal) atau 30 (mode akurasi tinggi). */
const fpsOf = (hq: boolean) => (hq ? 30 : 15);
const HQ_KEY = 'mwc.hq';
/** Pakai model heavy (bila sudah diunduh) di mode akurasi tinggi. */
const HEAVY_KEY = 'mwc.heavy';
const loadUseHeavy = () => {
  try {
    return localStorage.getItem(HEAVY_KEY) !== '0';
  } catch {
    return true;
  }
};
const loadHq = () => {
  try {
    return localStorage.getItem(HQ_KEY) === '1';
  } catch {
    return false;
  }
};
/** Nilai panjang klip = sampai akhir video. */
const ALL_CLIP = 9999;
const STEPS = ['Video', 'Lapangan', 'Proses', 'Periksa', 'Hasil'];
const DEFAULT_QUAD: Quad = [
  { x: 0.36, y: 0.4 },
  { x: 0.64, y: 0.4 },
  { x: 0.88, y: 0.88 },
  { x: 0.12, y: 0.88 },
];
/** Posisi awal 4 titik untuk tiap titik acuan (perkiraan sudut kamera di belakang lapangan). */
const REF_QUAD: Record<CalibRef, Quad> = {
  corners: DEFAULT_QUAD,
  nearHalf: [
    { x: 0.3, y: 0.45 },
    { x: 0.7, y: 0.45 },
    { x: 0.92, y: 0.92 },
    { x: 0.08, y: 0.92 },
  ],
  service: [
    { x: 0.32, y: 0.42 },
    { x: 0.68, y: 0.42 },
    { x: 0.82, y: 0.74 },
    { x: 0.18, y: 0.74 },
  ],
};
const REF_INFO: Record<CalibRef, { label: string; hint: [string, string, string, string]; how: string }> = {
  corners: { label: '4 sudut', hint: ['Kiri jauh', 'Kanan jauh', 'Kanan dekat', 'Kiri dekat'], how: '1–2 sudut baseline jauh · 3–4 sudut baseline dekat' },
  nearHalf: {
    label: 'Setengah dekat',
    hint: ['Net kiri', 'Net kanan', 'Kanan dekat', 'Kiri dekat'],
    how: '1–2 ujung net di garis samping · 3–4 sudut baseline dekat. Untuk rekaman yang sisi jauhnya terpotong.',
  },
  service: {
    label: 'Garis servis',
    hint: ['Servis jauh kiri', 'Servis jauh kanan', 'Servis dekat kanan', 'Servis dekat kiri'],
    how: 'Titik pertemuan garis servis dengan garis samping, di kedua sisi net. Untuk kamera dekat yang kedua baseline-nya terpotong.',
  },
};
/** Ruang di luar video (proporsi frame per sisi) saat "Perluas area" aktif. */
const CAL_MARGIN = 0.3;


const mmss = (s: number, cs = false) => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${(cs ? r.toFixed(2) : Math.floor(r).toString()).padStart(cs ? 5 : 2, '0').replace('.', ',')}`;
};
const fmt1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

interface Setup {
  sport: Sport;
  teamSize: 1 | 2;
  teamA: string[];
  teamB: string[];
  title: string;
  from?: { slug: string; matchId: string };
}

/** AI Match Analysis khusus pengguna yang sudah login (penyewa Wins Court atau akun umum). */
export function Analysis() {
  const [state, setState] = useState<'checking' | 'in' | 'out'>(auth.token ? 'checking' : 'out');
  useEffect(() => {
    if (!auth.token) return;
    api
      .me()
      .then(() => setState('in'))
      .catch(() => setState(auth.token ? 'in' : 'out'));
  }, []);
  if (state === 'checking') return <Loader text="Memeriksa akun…" />;
  if (state === 'out') return <LoginGate onDone={() => setState('in')} />;
  return <AnalysisApp />;
}

function LoginGate({ onDone }: { onDone: () => void }) {
  return (
    <div className="app an stack-lg">
      <div className="topbar">
        <Link to="/" className="icon-btn" aria-label="Kembali">
          <Back size={20} />
        </Link>
        <Brand sub="AI Match Analysis" />
      </div>
      <LoginCard
        onDone={onDone}
        title="Masuk untuk AI Match Analysis"
        hint="Untuk penyewa Wins Court dan pemilik akun umum. Sesudah masuk, langsung lanjut ke analisis."
      />
    </div>
  );
}

function AnalysisApp() {
  const [params] = useSearchParams();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [setup, setSetup] = useState<Setup>({
    sport: params.get('sport') === 'padel' ? 'padel' : 'badminton',
    teamSize: 2,
    teamA: ['', ''],
    teamB: ['', ''],
    title: 'AI Match Analysis',
  });
  const [src, setSrc] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ duration: number; aspect: number } | null>(null);
  const [clip, setClip] = useState({ start: 0, len: 60 });
  const [quad, setQuad] = useState<Quad>(DEFAULT_QUAD);
  const [calRef, setCalRef] = useState<CalibRef>('corners');
  const [nearIsA, setNearIsA] = useState(true);
  // Penanda posisi pemain di frame awal (gambar ternormalisasi) per slot; null = tidak dikunci.
  const [marks, setMarks] = useState<(Pt | null)[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [hq, setHqState] = useState(loadHq);
  const setHq = (v: boolean) => {
    setHqState(v);
    try {
      localStorage.setItem(HQ_KEY, v ? '1' : '0');
    } catch {
      /* penyimpanan tidak tersedia */
    }
  };
  const procVideo = useRef<HTMLVideoElement>(null);

  // Dari kartu match di sesi: isi olahraga, format & nama pemain otomatis.
  const slug = params.get('s');
  const matchId = params.get('m');
  useEffect(() => {
    if (!slug || !matchId) return;
    api
      .session(slug)
      .then(({ session: s }) => {
        const m = s.rounds.flatMap((r) => r.matches).find((x) => x.id === matchId);
        if (!m) return;
        const nm = (id: string) => s.players.find((p) => p.id === id)?.name ?? '';
        const court = s.courtNames[m.court] ?? '';
        setSetup({
          sport: s.sport,
          teamSize: m.a.length === 1 ? 1 : 2,
          teamA: m.a.map(nm),
          teamB: m.b.map(nm),
          title: `${s.name}${court ? ` · ${court}` : ''}`,
          from: { slug, matchId },
        });
      })
      .catch(() => toast('Data match tidak bisa dimuat, isi nama pemain manual.', true));
  }, [slug, matchId, toast]);

  useEffect(() => () => void (src && URL.revokeObjectURL(src)), [src]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  const names = useMemo(() => {
    const near = (nearIsA ? setup.teamA : setup.teamB).slice(0, setup.teamSize);
    const far = (nearIsA ? setup.teamB : setup.teamA).slice(0, setup.teamSize);
    return [...near, ...far].map((n, i) => n.trim() || `Pemain ${i + 1}`);
  }, [setup, nearIsA]);

  const end = meta ? Math.min(meta.duration, clip.start + clip.len) : 0;

  return (
    <div className="app an stack-lg">
      <div className="topbar">
        <Link to={setup.from ? `/s/${setup.from.slug}` : '/'} className="icon-btn" aria-label="Kembali">
          <Back size={20} />
        </Link>
        <Brand sub="AI Match Analysis" />
      </div>

      <div className="an-head">
        <div className="eyebrow">{setup.sport === 'badminton' ? 'Badminton' : 'Padel'} · {setup.teamSize === 1 ? 'Tunggal' : 'Ganda'}</div>
        <h1 className="an-title">AI Match Analysis</h1>
        <p className="small mute">Hitung pukulan, jarak lari, zona main & kalori dari video main — langsung di HP, video tidak diunggah.</p>
      </div>

      <ol className="an-steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i < step ? 'done' : i === step ? 'on' : ''}>
            <span className="an-step-n">{i < step ? '✓' : i + 1}</span>
            <span className="an-step-l">{s}</span>
          </li>
        ))}
      </ol>

      {/* Video tersembunyi untuk membaca frame (harus ada di DOM untuk Safari iPhone). */}
      {src && <video ref={procVideo} src={src} muted playsInline preload="auto" className="an-hidden-video" />}

      {step === 0 && (
        <SetupStep
          setup={setup}
          setSetup={setSetup}
          src={src}
          meta={meta}
          clip={clip}
          setClip={setClip}
          onFile={(f) => {
            if (src) URL.revokeObjectURL(src);
            setSrc(URL.createObjectURL(f));
            setMeta(null);
            setResult(null);
          }}
          onMeta={(m) => {
            setMeta(m);
            // Video pendek (≤ 60 dtk): langsung dianalisis seluruhnya.
            setClip({ start: 0, len: m.duration <= 60 ? ALL_CLIP : 60 });
          }}
          onNext={() => setStep(1)}
        />
      )}
      {step === 1 && src && meta && (
        <CalibStep
          src={src}
          sport={setup.sport}
          at={clip.start + 0.5}
          quad={quad}
          setQuad={setQuad}
          calRef={calRef}
          setCalRef={setCalRef}
          nearIsA={nearIsA}
          setNearIsA={setNearIsA}
          teamA={setup.teamA.slice(0, setup.teamSize)}
          teamB={setup.teamB.slice(0, setup.teamSize)}
          names={names}
          marks={marks}
          setMarks={setMarks}
          hq={hq}
          setHq={setHq}
          onBack={() => setStep(0)}
          onNext={() => setStep(2)}
        />
      )}
      {step === 2 && meta && (
        <ProcessStep
          video={procVideo}
          src={src!}
          hq={hq}
          setup={setup}
          cal={{ sport: setup.sport, quad, aspect: meta.aspect, ref: calRef }}
          start={clip.start}
          end={end}
          names={names}
          anchors={marks.flatMap((m, slot) =>
            m && slot < setup.teamSize * 2 ? [{ slot, frame: Math.round(0.5 * fpsOf(hq)), court: calibMaps({ sport: setup.sport, quad, aspect: meta.aspect, ref: calRef }).toCourt(m) }] : [],
          )}
          onCancel={() => setStep(1)}
          onDone={(r) => {
            setResult(r);
            setStep(3);
          }}
        />
      )}
      {step === 3 && result && src && (
        <ReviewStep
          src={src}
          r={result}
          setR={setResult}
          onBack={() => setStep(1)}
          onNext={() => setStep(4)}
          onHq={
            result.hq
              ? undefined
              : () => {
                  setHq(true);
                  setStep(2);
                }
          }
        />
      )}
      {step === 4 && result && src && <ResultStep src={src} r={result} setR={setResult} patch={(x) => setResult((cur) => (cur ? { ...cur, ...x } : cur))} end={end} onBack={() => setStep(3)} from={setup.from} />}
    </div>
  );
}

/* ---------------- 1. Video ---------------- */

function SetupStep({
  setup,
  setSetup,
  src,
  meta,
  clip,
  setClip,
  onFile,
  onMeta,
  onNext,
}: {
  setup: Setup;
  setSetup: (s: Setup) => void;
  src: string | null;
  meta: { duration: number; aspect: number } | null;
  clip: { start: number; len: number };
  setClip: (c: { start: number; len: number }) => void;
  onFile: (f: File) => void;
  onMeta: (m: { duration: number; aspect: number }) => void;
  onNext: () => void;
}) {
  const preview = useRef<HTMLVideoElement>(null);
  const locked = !!setup.from;
  const setName = (team: 'teamA' | 'teamB', i: number, v: string) => {
    const arr = [...setup[team]];
    arr[i] = v;
    setSetup({ ...setup, [team]: arr });
  };
  useEffect(() => {
    const v = preview.current;
    if (v && meta) v.currentTime = clip.start + 0.1;
  }, [clip.start, meta]);
  // Sisa durasi dari titik mulai; pilihan panjang yang melebihi sisa ini disembunyikan.
  const remain = meta ? Math.max(0.5, meta.duration - clip.start) : 120;
  const lenOptions = [30, 60, 90, 120].filter((x) => x < remain - 1).map((x) => ({ v: x, label: `${x} dtk` }));
  if (remain <= 121) lenOptions.push({ v: ALL_CLIP, label: `Semua · ${mmss(remain)}` });
  const lenValue = remain <= 121 && clip.len >= remain - 1 ? ALL_CLIP : Math.min(clip.len, 120);
  return (
    <div className="lay2 tall3">
      <div className="card stack c1">
        <div className="row-between">
          <h3>Pertandingan</h3>
          {locked && <span className="chip chip-lime tiny">Dari match sesi</span>}
        </div>
        {!locked && (
          <div className="row wrap">
            <div className="grow" style={{ minWidth: 160 }}>
              <Seg
                value={setup.sport}
                onChange={(v) => setSetup({ ...setup, sport: v })}
                options={[
                  {
                    v: 'badminton',
                    label: (
                      <span className="an-sport">
                        <Shuttle size={18} /> Badminton
                      </span>
                    ),
                  },
                  {
                    v: 'padel',
                    label: (
                      <span className="an-sport">
                        <Ball size={16} /> Padel
                      </span>
                    ),
                  },
                ]}
              />
            </div>
            <div className="grow" style={{ minWidth: 160 }}>
              <Seg
                value={setup.teamSize}
                onChange={(v) => setSetup({ ...setup, teamSize: v })}
                options={[
                  { v: 2, label: 'Ganda' },
                  { v: 1, label: 'Tunggal' },
                ]}
              />
            </div>
          </div>
        )}
        <div className="an-teams">
          {(['teamA', 'teamB'] as const).map((team, ti) => (
            <div key={team} className="stack" style={{ gap: 6 }}>
              <span className="label">{ti === 0 ? 'Tim A' : 'Tim B'}</span>
              {Array.from({ length: setup.teamSize }, (_, i) => (
                <input
                  key={i}
                  className="input"
                  value={setup[team][i] ?? ''}
                  placeholder={`Pemain ${ti * setup.teamSize + i + 1}`}
                  onChange={(e) => setName(team, i, e.target.value)}
                  maxLength={24}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="card stack c2 r13">
        <h3>Pilih video</h3>
        <label className="an-drop">
          <input
            type="file"
            accept="video/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
            }}
          />
          <b>{src ? 'Ganti video' : 'Pilih video dari galeri'}</b>
          <span className="tiny mute">MP4 / MOV dari HP. Paling bagus 30–90 detik, direkam dari belakang lapangan.</span>
        </label>
        {src && (
          <>
            <video
              ref={preview}
              src={src}
              className="an-preview"
              muted
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (!v.videoWidth) return;
                // Sebagian rekaman (WebM) belum punya durasi: lompat ke akhir supaya browser menghitungnya.
                if (!Number.isFinite(v.duration)) v.currentTime = 1e7;
                else onMeta({ duration: v.duration, aspect: v.videoWidth / v.videoHeight });
              }}
              onDurationChange={(e) => {
                const v = e.currentTarget;
                if (meta || !v.videoWidth || !Number.isFinite(v.duration)) return;
                onMeta({ duration: v.duration, aspect: v.videoWidth / v.videoHeight });
                v.currentTime = 0.1;
              }}
              onError={() => onMeta({ duration: 0, aspect: 16 / 9 })}
            />
            {meta && meta.duration > 0 && (
              <div className="stack">
                <label className="field">
                  <span className="label">
                    Mulai dari <b className="num">{mmss(clip.start)}</b> · durasi video {mmss(meta.duration)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, meta.duration - 3)}
                    step={0.5}
                    value={clip.start}
                    onChange={(e) => setClip({ ...clip, start: Number(e.target.value) })}
                  />
                </label>
                <span className="label">Panjang yang dianalisis</span>
                <Seg value={lenValue} onChange={(v) => setClip({ ...clip, len: v })} options={lenOptions} />
                {meta.duration < 2 && <div className="banner banner-warn small">Video terlalu pendek. Pakai video minimal 2 detik.</div>}
              </div>
            )}
            {meta && meta.duration === 0 && <div className="banner banner-danger">Video ini tidak bisa dibaca browser. Coba rekam ulang dalam format MP4 (H.264).</div>}
          </>
        )}
      </div>

      <div className="card card-surface stack c1" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 8 }}>
          <Info size={18} />
          <b className="small">Tips rekam supaya akurat</b>
        </div>
        <ul className="an-tips small mute">
          <li>
            <b>Kamera diam</b>: pakai tripod atau sandarkan HP. Kamera yang dipegang tangan tetap bisa, tapi kurang akurat.
          </li>
          <li>
            <b>Tinggi & agak jauh</b> di belakang baseline (±2–3 m di atas lantai), supaya pemain jauh tidak tertutup net.
          </li>
          <li>Seluruh lapangan terlihat. Kalau ada sudut terpotong, pilih titik acuan lain di langkah Lapangan.</li>
          <li>
            Rekam <b>1080p 60 fps</b> bila bisa: kok/bola kecil jadi lebih tajam dan tidak kabur.
          </li>
          <li>Cahaya terang dan merata; hindari merekam melawan lampu atau jendela.</li>
          <li>
            <b>Suara aktif</b> (jangan dibisukan): bunyi raket membantu AI menghitung pukulan. Hindari musik latar.
          </li>
        </ul>
      </div>

      <button className="btn btn-primary btn-lg btn-block c1" disabled={!src || !meta || meta.duration < 2} onClick={onNext}>
        Lanjut: tandai lapangan
      </button>
    </div>
  );
}

/* ---------------- 2. Lapangan ---------------- */

function CalibStep({
  src,
  sport,
  at,
  quad,
  setQuad,
  calRef,
  setCalRef,
  nearIsA,
  setNearIsA,
  teamA,
  teamB,
  names,
  marks,
  setMarks,
  hq,
  setHq,
  onBack,
  onNext,
}: {
  src: string;
  sport: Sport;
  at: number;
  hq: boolean;
  setHq: (v: boolean) => void;
  quad: Quad;
  setQuad: (q: Quad) => void;
  calRef: CalibRef;
  setCalRef: (r: CalibRef) => void;
  nearIsA: boolean;
  setNearIsA: (v: boolean) => void;
  teamA: string[];
  teamB: string[];
  names: string[];
  marks: (Pt | null)[];
  setMarks: (m: (Pt | null)[]) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [mode, setMode] = useState<'court' | 'players'>('court');
  const [pdrag, setPdrag] = useState<number | null>(null);
  const teamSize = names.length / 2;
  const { spec: cspec, toImage: cToImage } = calibMaps({ sport, quad, aspect: 1, ref: calRef });
  // "Perluas area": ruang kosong di sekeliling video supaya titik di luar frame bisa ditandai.
  const outside = quad.some((p) => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1);
  const [wideOn, setWide] = useState(outside);
  const wide = wideOn || outside;
  const M = wide ? CAL_MARGIN : 0;
  const k = 1 + 2 * M;
  /** Titik frame video (0..1, boleh di luar) → persen posisi di kotak kalibrasi. */
  const pos = (p: Pt) => ({ left: `${((p.x + M) / k) * 100}%`, top: `${((p.y + M) / k) * 100}%` });
  const info = REF_INFO[calRef];
  // Posisi awal penanda: tengah area main tiap pemain (kiri/kanan, dekat/jauh).
  const markAt = (slot: number): Pt => {
    const m = marks[slot];
    if (m) return m;
    const near = slot < teamSize;
    const idx = slot % teamSize;
    const x = teamSize === 1 ? cspec.W / 2 : cspec.W * (idx === 0 ? 0.28 : 0.72);
    return cToImage({ x, y: near ? cspec.L * 0.8 : cspec.L * 0.2 });
  };
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);

  const draw = useCallback(() => {
    const v = video.current;
    const c = canvas.current;
    if (!v || !c || !v.videoWidth) return;
    // Ukuran frame video di kanvas; kanvas = frame + ruang di luar video (bila diperluas).
    const W = v.videoWidth > 1280 ? 1280 : v.videoWidth;
    const H = Math.round((W * v.videoHeight) / v.videoWidth);
    c.width = Math.round(W * k);
    c.height = Math.round(H * k);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0e1714';
    ctx.fillRect(0, 0, c.width, c.height);
    if (M) {
      // Arsiran tipis = area di luar rekaman.
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 2;
      for (let d = -c.height; d < c.width; d += 28) {
        ctx.beginPath();
        ctx.moveTo(d, 0);
        ctx.lineTo(d + c.height, c.height);
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.translate(M * W, M * H);
    ctx.drawImage(v, 0, 0, W, H);
    if (M) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.setLineDash([10, 8]);
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, W, H);
      ctx.setLineDash([]);
    }
    const { spec, toImage } = calibMaps({ sport, quad, aspect: W / H, ref: calRef });
    ctx.lineWidth = Math.max(2, W / 400);
    ctx.strokeStyle = '#C6FF3D';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 4;
    for (const [a, b] of courtLines(spec)) {
      const A = toImage(a);
      const B = toImage(b);
      ctx.beginPath();
      ctx.moveTo(A.x * W, A.y * H);
      ctx.lineTo(B.x * W, B.y * H);
      ctx.stroke();
    }
    // Net
    const n1 = toImage({ x: -0.3, y: spec.L / 2 });
    const n2 = toImage({ x: spec.W + 0.3, y: spec.L / 2 });
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(3, W / 260);
    ctx.beginPath();
    ctx.moveTo(n1.x * W, n1.y * H);
    ctx.lineTo(n2.x * W, n2.y * H);
    ctx.stroke();
    ctx.restore();
  }, [quad, sport, calRef, M, k]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const onSeeked = () => {
      setReady(true);
      draw();
    };
    v.addEventListener('seeked', onSeeked);
    const go = () => (v.currentTime = at);
    if (v.readyState >= 1) go();
    else v.addEventListener('loadedmetadata', go, { once: true });
    return () => v.removeEventListener('seeked', onSeeked);
  }, [at, draw]);
  useEffect(() => {
    if (ready) draw();
  }, [ready, draw]);

  const move = (e: RPointerEvent) => {
    if ((drag === null && pdrag === null) || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const lim = (v: number) => Math.min(1 + M, Math.max(-M, v));
    const p = { x: lim(((e.clientX - r.left) / r.width) * k - M), y: lim(((e.clientY - r.top) / r.height) * k - M) };
    if (pdrag !== null) {
      const m = [...marks];
      m[pdrag] = p;
      setMarks(m);
      return;
    }
    const q = [...quad] as Quad;
    q[drag!] = p;
    setQuad(q);
  };
  const stopDrag = () => {
    setDrag(null);
    setPdrag(null);
  };
  const lockedCount = marks.slice(0, names.length).filter(Boolean).length;

  const nearNames = (nearIsA ? teamA : teamB).filter(Boolean).join(' & ') || (nearIsA ? 'Tim A' : 'Tim B');
  const farNames = (nearIsA ? teamB : teamA).filter(Boolean).join(' & ') || (nearIsA ? 'Tim B' : 'Tim A');

  return (
    <div className="lay2 tall3 main-side">
      <div className="card stack c1 r13">
        <div>
          <h3>{mode === 'court' ? 'Tandai lapangan' : 'Kunci posisi pemain'}</h3>
          <p className="small mute">
            {mode === 'court' ? (
              <>
                Geser 4 titik ke titik acuan sampai <b>garis lime menempel garis putih</b>. Lapangan tidak terlihat penuh? Pilih titik acuan lain
                atau perluas area untuk menaruh titik di luar video.
              </>
            ) : (
              <>
                Geser tiap penanda ke <b>kaki pemainnya</b>. Mesin akan mengikuti pemain ini dan mengabaikan penonton atau pemain lapangan lain.
              </>
            )}
          </p>
        </div>
        <Seg
          value={mode}
          onChange={setMode}
          options={[
            { v: 'court', label: 'Garis lapangan' },
            { v: 'players', label: `Posisi pemain${lockedCount ? ` · ${lockedCount} 🔒` : ''}` },
          ]}
        />
        {mode === 'court' && (
          <div className="stack" style={{ gap: 6 }}>
            <span className="label">Titik acuan</span>
            <div className="an-chips" role="radiogroup">
              {(Object.keys(REF_INFO) as CalibRef[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={calRef === r}
                  className={calRef === r ? 'on' : ''}
                  onClick={() => {
                    if (r === calRef) return;
                    setCalRef(r);
                    setQuad(REF_QUAD[r]);
                  }}
                >
                  {REF_INFO[r].label}
                </button>
              ))}
              <button type="button" className={wide ? 'on' : ''} disabled={outside} onClick={() => setWide(!wideOn)} title="Tambah ruang di luar video untuk titik yang terpotong">
                {wide ? '✓ ' : ''}Perluas area
              </button>
            </div>
          </div>
        )}
        <div className="an-calib" ref={box} onPointerMove={move} onPointerUp={stopDrag} onPointerCancel={stopDrag}>
          <video ref={video} src={src} muted playsInline preload="auto" className="an-hidden-video" />
          <canvas ref={canvas} />
          {!ready && <div className="an-calib-wait small">Memuat frame…</div>}
          {mode === 'players' &&
            names.map((nm, slot) => {
              const p = markAt(slot);
              return (
                <button
                  key={slot}
                  type="button"
                  className={`an-pmark${marks[slot] ? ' set' : ''}${pdrag === slot ? ' on' : ''}`}
                  style={{ ...pos(p), ['--c' as string]: PLAYER_COLORS[slot % 4] }}
                  aria-label={`Posisi ${nm}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                    setPdrag(slot);
                  }}
                  onPointerMove={move}
                  onPointerUp={stopDrag}
                >
                  <span className="an-pmark-name">
                    {marks[slot] ? '🔒 ' : ''}
                    {nm}
                  </span>
                  <span className="an-pmark-dot">{slot + 1}</span>
                </button>
              );
            })}
          {mode === 'court' && quad.map((p, i) => (
            <button
              key={i}
              type="button"
              className={`an-handle${drag === i ? ' on' : ''}`}
              style={pos(p)}
              aria-label={info.hint[i]}
              title={info.hint[i]}
              onPointerDown={(e) => {
                e.preventDefault();
                (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                setDrag(i);
              }}
              onPointerMove={move}
              onPointerUp={() => setDrag(null)}
            >
              {i + 1}
            </button>
          ))}
        </div>
        {mode === 'court' ? (
          <>
            <div className="tiny mute">
              {info.hint.map((h, i) => `${i + 1} ${h.toLowerCase()}`).join(' · ')} (dilihat dari kamera). {info.how}
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => setQuad(REF_QUAD[calRef])}>
              Ulangi titik
            </button>
          </>
        ) : (
          <>
            <div className="tiny mute">
              Opsional tapi sangat disarankan. Hanya penanda yang digeser yang dikunci ({lockedCount}/{names.length}). Posisi juga bisa dikoreksi nanti di langkah Periksa.
            </div>
            <button className="btn btn-ghost btn-sm" disabled={!lockedCount} onClick={() => setMarks([])}>
              Hapus kunci posisi
            </button>
          </>
        )}
      </div>

      <div className="card stack c2">
        <h3>Siapa di dekat kamera?</h3>
        <Seg
          value={nearIsA ? 'a' : 'b'}
          onChange={(v) => setNearIsA(v === 'a')}
          options={[
            { v: 'a', label: 'Tim A' },
            { v: 'b', label: 'Tim B' },
          ]}
        />
        <div className="an-sides small">
          <div>
            <span className="eyebrow">Sisi jauh</span>
            <b>{farNames}</b>
          </div>
          <div>
            <span className="eyebrow">Dekat kamera</span>
            <b>{nearNames}</b>
          </div>
        </div>
      </div>

      <div className="card stack c2" style={{ gap: 8 }}>
        <Switch
          on={hq}
          onChange={setHq}
          label="Mode akurasi tinggi"
          hint="Lebih teliti: kenali pemain dari warna baju, lacak dua arah, sisi jauh diperbesar, kok dicari di resolusi asli & fps asli video"
        />
        {hq && (
          <div className="banner banner-warn small">
            <span>
              Proses analisis akan <b>±2–3× lebih lama</b> (lebih lama lagi untuk video 60 fps atau dengan model heavy) dan HP bisa lebih panas. Biarkan layar
              menyala sampai selesai.
            </span>
          </div>
        )}
        {hq && <HeavyModel />}
      </div>

      <div className="row c2">
        <button className="btn btn-ghost" onClick={onBack}>
          Kembali
        </button>
        <button className="btn btn-primary btn-lg grow" disabled={!ready} onClick={onNext}>
          Garis sudah pas, proses
        </button>
      </div>
    </div>
  );
}

/* ---------------- 3. Proses ---------------- */

function ProcessStep({
  video,
  src,
  hq,
  setup,
  cal,
  start,
  end,
  names,
  anchors,
  onCancel,
  onDone,
}: {
  video: React.RefObject<HTMLVideoElement | null>;
  src: string;
  hq: boolean;
  setup: Setup;
  cal: Calib;
  start: number;
  end: number;
  names: string[];
  anchors: Anchor[];
  onCancel: () => void;
  onDone: (r: Result) => void;
}) {
  const [status, setStatus] = useState('Menyiapkan…');
  const [progress, setProgress] = useState(0);
  const [eta, setEta] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [delegate, setDelegate] = useState<string | null>(null);
  const [run, setRun] = useState<{ fps: number; heavy: boolean } | null>(null);
  const pausedRef = useRef(false);
  const cancelled = useRef(false);
  const preview = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    cancelled.current = false;
    let engine: Engine | null = null;
    let lock: { release(): Promise<void> } | null = null;
    (async () => {
      try {
        const v = video.current;
        if (!v) throw new Error('Video belum siap');
        if (v.readyState < 1) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }));
        try {
          lock = await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null;
        } catch {
          /* tidak didukung */
        }
        // Bunyi pukulan dibaca dari audio sambil frame diproses.
        const onsetsP = audioOnsets(src, start, end);
        // Akurasi tinggi: ikuti fps asli video (24–60): kok tidak "melompat" jauh antar frame, dan
        // tidak ada frame kembar (video 25 fps yang diambil 30×/dtk) yang mengacaukan deteksi gerak.
        let FPS = fpsOf(hq);
        if (hq) {
          setStatus('Membaca fps video…');
          const native = await detectFps(v);
          if (native) FPS = Math.min(60, native);
        }
        engine = await loadEngine(setup.teamSize, setStatus, hq, farTileCount(cal, v.videoWidth, v.videoHeight, hq), hq && loadUseHeavy());
        if (cancelled.current) return;
        setDelegate(engine.delegate);
        setRun({ fps: FPS, heavy: engine.heavy });
        // Titik kunci dibuat dengan fps bawaan → sesuaikan nomor framenya dengan fps yang dipakai.
        const base = fpsOf(hq);
        const keys = FPS === base ? anchors : anchors.map((a) => ({ ...a, frame: Math.round((a.frame / base) * FPS) }));
        const proc = new FrameProcessor(engine, v, cal);
        const obs: FrameObs[] = [];
        const total = Math.max(1, Math.floor((end - start) * FPS));
        const t0 = performance.now();
        setStatus(`Melacak pemain, gerakan, dan ${cal.sport === 'padel' ? 'bola' : 'kok'}…`);
        for (let i = 0; i < total; i++) {
          while (pausedRef.current && !cancelled.current) await new Promise((r) => setTimeout(r, 200));
          if (cancelled.current) return;
          const t = start + i / FPS;
          await seek(v, t);
          const o = proc.process(t);
          obs.push(o);
          if (i % 3 === 0) {
            setProgress((i + 1) / total);
            const el = (performance.now() - t0) / 1000;
            setEta(i > 10 ? (el / (i + 1)) * (total - i - 1) : null);
            drawPreview(preview.current, v, o);
          }
        }
        setStatus('Menghitung pukulan…');
        setProgress(1);
        await new Promise((r) => setTimeout(r, 30));
        // Kalibrasi lapangan dibuat di frame 0,5 dtk → frame itu jadi acuan gerak kamera.
        camRebase(obs, Math.round(0.5 * FPS));
        const onsets = await onsetsP;
        const calib: Calib = { sport: cal.sport, quad: cal.quad, aspect: cal.aspect, ref: cal.ref };
        const tracks = trackPlayers(obs, calib, setup.teamSize, keys, { bidir: hq });
        const shuttle = trackShuttle(obs, tracks, cal.aspect);
        const hits = detectHits(obs, tracks, shuttle, cal.sport, setup.teamSize, onsets ?? []);
        const frames = obs.map((o) => ({ t: o.t, cam: o.cam }));
        onDone({
          sport: cal.sport,
          teamSize: setup.teamSize,
          cal: calib,
          start,
          frames,
          onsets,
          hq,
          quality: assessQuality(frames, tracks, shuttle, onsets, Math.min(v.videoWidth, v.videoHeight)),
          tracks,
          shuttle,
          hits,
          names,
          weights: names.map(() => 65),
          obs,
          anchors: keys,
          title: setup.title,
        });
      } catch (e) {
        console.error(e);
        setError((e as Error).message || 'Gagal memproses video');
      } finally {
        engine?.close();
        lock?.release().catch(() => {});
      }
    })();
    return () => {
      cancelled.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="stack-lg an-narrow">
      <div className="card stack">
        <h3>{error ? 'Gagal memproses' : 'Sedang menganalisis'}</h3>
        {error ? (
          <div className="banner banner-danger">{error}</div>
        ) : (
          <p className="small mute">Biarkan layar menyala supaya proses tidak berhenti. Video tidak diunggah.</p>
        )}
        <canvas ref={preview} className="an-proc-preview" />
        <div className="an-bar">
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <div className="row-between small">
          <span>
            <b className="num">{Math.round(progress * 100)}%</b> <span className="mute">{status}</span>
          </span>
          {eta !== null && <span className="tiny mute num">sisa ±{mmss(eta)}</span>}
        </div>
        {delegate === 'CPU' && <div className="tiny mute">HP ini memakai mode CPU, proses lebih lama. Hasil tetap sama.</div>}
        {hq && (
          <div className="tiny mute">
            Mode akurasi tinggi aktif{run ? ` · ${run.fps} frame/dtk${run.heavy ? ' · model heavy' : ''}` : ''}: proses lebih lama dari biasa.
          </div>
        )}
        <div className="row">
          <button
            className="btn btn-ghost grow"
            disabled={!!error}
            onClick={() => {
              pausedRef.current = !pausedRef.current;
              setPaused(pausedRef.current);
            }}
          >
            {paused ? 'Lanjutkan' : 'Jeda'}
          </button>
          <button
            className="btn btn-danger"
            onClick={() => {
              cancelled.current = true;
              onCancel();
            }}
          >
            Hentikan
          </button>
        </div>
      </div>
    </div>
  );
}

function drawPreview(c: HTMLCanvasElement | null, v: HTMLVideoElement, o: FrameObs) {
  if (!c) return;
  const W = 480;
  const H = Math.round((W * v.videoHeight) / v.videoWidth) || 270;
  if (c.width !== W) c.width = W;
  if (c.height !== H) c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(v, 0, 0, W, H);
  ctx.fillStyle = 'rgba(14,23,20,0.25)';
  ctx.fillRect(0, 0, W, H);
  for (const p of o.poses) {
    ctx.strokeStyle = '#C6FF3D';
    ctx.lineWidth = 2;
    ctx.strokeRect(p.box.x * W, p.box.y * H, p.box.w * W, p.box.h * H);
    ctx.fillStyle = '#C6FF3D';
    ctx.beginPath();
    ctx.arc(p.foot.x * W, p.foot.y * H, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  for (const b of o.blobs.slice(0, 12)) {
    ctx.beginPath();
    ctx.arc(b.x * W, b.y * H, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ---------------- 4. Periksa ---------------- */

/** Ringkasan kualitas rekaman + saran supaya hasil berikutnya lebih akurat. */
function QualityNote({ q, names, sport, onHq }: { q: Quality; names: string[]; sport: Sport; onHq?: () => void }) {
  const ball = sport === 'padel' ? 'bola' : 'kok';
  const issues: string[] = [];
  if (q.camDrift > 0.06) issues.push('Kamera bergerak selama rekaman. Posisi sudah dikoreksi otomatis, tapi tripod memberi hasil paling akurat.');
  const low = q.coverage.map((c, i) => ({ c, n: names[i] })).filter((x) => x.c < 0.4);
  if (low.length)
    issues.push(
      `${low.map((x) => `${x.n} (${Math.round(x.c * 100)}%)`).join(', ')} jarang terlihat jelas. Kunci posisinya lewat "Koreksi posisi pemain" di bawah, atau rekam dari tempat lebih tinggi.`,
    );
  if (q.shuttle < 0.08) issues.push(`${ball[0].toUpperCase() + ball.slice(1)} jarang terdeteksi. Rekam 60 fps dengan cahaya terang supaya ${ball} tidak kabur.`);
  if (q.res && q.res < 700) issues.push(`Resolusi video rendah (${q.res}p). Rekam minimal 720p, lebih baik 1080p.`);
  if (q.onsets === null) issues.push('Video tanpa suara: pukulan dihitung dari gerakan saja. Rekam dengan suara aktif supaya bunyi raket ikut membantu.');
  const label = q.level === 'good' ? 'Baik' : q.level === 'ok' ? 'Cukup' : 'Kurang';
  return (
    <div className={`banner ${q.level === 'good' ? 'banner-lime' : 'banner-warn'} small stack`} style={{ gap: 6 }}>
      <div>
        Kualitas rekaman: <b>{label}</b>
        {q.onsets ? <span className="mute"> · {q.onsets} bunyi pukulan terdengar</span> : null}
      </div>
      {issues.length > 0 && (
        <ul className="an-tips" style={{ margin: 0 }}>
          {issues.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {onHq && q.level !== 'good' && (
        <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onHq}>
            Proses ulang dengan akurasi tinggi
          </button>
          <span className="tiny mute">±2–3× lebih lama</span>
        </div>
      )}
    </div>
  );
}

function ReviewStep({
  src,
  r,
  setR,
  onBack,
  onNext,
  onHq,
}: {
  src: string;
  r: Result;
  setR: (r: Result) => void;
  onBack: () => void;
  onNext: () => void;
  /** Proses ulang dengan mode akurasi tinggi (tidak ada bila sudah). */
  onHq?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(r.start);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [sel, setSel] = useState<string | null>(null);
  const locked = useRef(new Set<string>());
  const playerBox = useRef<HTMLDivElement>(null);
  const [fixPos, setFixPos] = useState(false);
  const [pdrag, setPdrag] = useState<{ slot: number; p: Pt } | null>(null);
  const dt = frameDt(r.frames);
  const t0 = r.frames[0]?.t ?? r.start;
  const t1 = r.frames[r.frames.length - 1]?.t ?? r.start;
  const span = Math.max(1, t1 - t0);
  const PX = 56; // piksel per detik di timeline

  const redraw = useCallback(() => {
    const v = video.current;
    const c = canvas.current;
    if (!v || !c) return;
    const rect = v.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(rect.width * dpr)) c.width = Math.round(rect.width * dpr);
    if (c.height !== Math.round(rect.height * dpr)) c.height = Math.round(rect.height * dpr);
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    drawOverlay(ctx, r, frameAt(r, v.currentTime), 0, 0, c.width, c.height, { selectedHit: sel, time: v.currentTime });
  }, [r, sel]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let raf = 0;
    const loop = () => {
      setT(v.currentTime);
      if (v.currentTime >= t1) {
        v.pause();
      }
      redraw();
      if (!v.paused) raf = requestAnimationFrame(loop);
    };
    const onPlay = () => {
      setPlaying(true);
      raf = requestAnimationFrame(loop);
    };
    const onPause = () => {
      setPlaying(false);
      loop();
    };
    const onSeeked = () => loop();
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('seeked', onSeeked);
    v.addEventListener('loadeddata', onSeeked);
    window.addEventListener('resize', redraw);
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('seeked', onSeeked);
      v.removeEventListener('loadeddata', onSeeked);
      window.removeEventListener('resize', redraw);
    };
  }, [redraw, t1]);

  useEffect(() => {
    const v = video.current;
    if (v) v.currentTime = r.start;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (video.current) video.current.playbackRate = rate;
  }, [rate]);
  useEffect(() => {
    redraw();
  }, [redraw]);

  // Timeline mengikuti posisi putar.
  useEffect(() => {
    const s = strip.current;
    if (!s) return;
    const x = (t - t0) * PX;
    if (x < s.scrollLeft + 40 || x > s.scrollLeft + s.clientWidth - 40) s.scrollLeft = x - s.clientWidth / 2;
  }, [t, t0]);

  const go = (time: number) => {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.max(t0, Math.min(t1, time));
  };
  const update = (fn: (r: Result) => void) => {
    const next: Result = { ...r, hits: r.hits.map((h) => ({ ...h })), tracks: [...r.tracks] };
    fn(next);
    classifyAll(next.hits, next.frames, next.tracks, next.shuttle, next.sport, next.teamSize, locked.current);
    setR(next);
  };
  const selected = r.hits.find((h) => h.id === sel) ?? null;
  const counts = r.names.map((_, i) => r.hits.filter((h) => h.player === i).length);

  // Koreksi posisi: geser penanda pemain di frame ini → titik kunci → lacak ulang semua pemain.
  const fiNow = frameAt(r, t);
  const anchors = r.anchors ?? [];
  const footAt = (slot: number): Pt => {
    const tr = r.tracks[slot];
    for (let k = 0; k < 30; k++) {
      const f = tr?.frames[fiNow - k] ?? tr?.frames[fiNow + k];
      if (f) return f.foot;
    }
    const { spec, toImage } = calibMaps(r.cal);
    const near = slot < r.teamSize;
    const cam = r.frames[fiNow]?.cam;
    return camApply(cam && camInvert(cam), toImage({ x: spec.W * (r.teamSize === 1 ? 0.5 : slot % r.teamSize ? 0.72 : 0.28), y: near ? spec.L * 0.8 : spec.L * 0.2 }), r.cal.aspect);
  };
  const pointer = (e: RPointerEvent): Pt | null => {
    const b = playerBox.current?.getBoundingClientRect();
    if (!b) return null;
    return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) };
  };
  const retrack = (list: Anchor[]) => {
    if (!r.obs) return;
    const next: Result = { ...r, anchors: list, tracks: trackPlayers(r.obs, r.cal, r.teamSize, list, { bidir: !!r.hq }), hits: r.hits.map((h) => ({ ...h })) };
    classifyAll(next.hits, next.frames, next.tracks, next.shuttle, next.sport, next.teamSize, locked.current);
    setR(next);
  };
  const commitPos = () => {
    if (!pdrag) return;
    // Titik di frame ini → frame kalibrasi (kamera bisa bergerak) → lapangan.
    const court = calibMaps(r.cal).toCourt(camApply(r.frames[fiNow]?.cam, pdrag.p, r.cal.aspect));
    retrack([...anchors.filter((a) => !(a.slot === pdrag.slot && a.frame === fiNow)), { slot: pdrag.slot, frame: fiNow, court }]);
    setPdrag(null);
  };

  return (
    <div className="stack-lg">
      <div className="card lay2 tight tall2 main-side">
        <div className="stack c2">
        <div className="row-between">
          <h3>Periksa pukulan</h3>
          <span className="chip tiny">{r.hits.length} pukulan</span>
        </div>
        {r.quality && <QualityNote q={r.quality} names={r.names} sport={r.sport} onHq={onHq} />}
        <p className="small mute">
          Geser garis waktu. Ketuk tanda bulat untuk mengubah pemukul atau jenis pukulan. Ada pukulan terlewat? Berhenti di saat raket kena {r.sport === 'padel' ? 'bola' : 'kok'}, tekan <b>+</b>. Salah deteksi? Pilih lalu tekan <b>−</b>.
        </p>
        </div>
        <div className="stack c1 r12">
        <div className="an-player" ref={playerBox} onPointerMove={(e) => pdrag && setPdrag({ slot: pdrag.slot, p: pointer(e) ?? pdrag.p })} onPointerUp={commitPos}>
          <video ref={video} src={src} playsInline muted preload="auto" onClick={() => (video.current?.paused ? video.current.play() : video.current?.pause())} />
          <canvas ref={canvas} />
          {fixPos &&
            !playing &&
            r.names.map((nm, slot) => {
              const p = pdrag?.slot === slot ? pdrag.p : footAt(slot);
              const isLocked = anchors.some((a) => a.slot === slot && a.frame === fiNow);
              return (
                <button
                  key={slot}
                  type="button"
                  className={`an-pmark${isLocked ? ' set' : ''}${pdrag?.slot === slot ? ' on' : ''}`}
                  style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, ['--c' as string]: PLAYER_COLORS[slot % 4] }}
                  aria-label={`Geser posisi ${nm}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                    setPdrag({ slot, p });
                  }}
                  onPointerMove={(e) => pdrag && setPdrag({ slot, p: pointer(e) ?? p })}
                  onPointerUp={commitPos}
                >
                  <span className="an-pmark-name">
                    {isLocked ? '🔒 ' : ''}
                    {nm}
                  </span>
                  <span className="an-pmark-dot">{slot + 1}</span>
                </button>
              );
            })}
          <div className="an-fab">
            <button className="an-fab-btn minus" disabled={!selected} aria-label="Hapus pukulan terpilih" onClick={() => selected && (update((n) => (n.hits = n.hits.filter((h) => h.id !== selected.id))), setSel(null))}>
              −
            </button>
            <button
              className="an-fab-btn plus"
              aria-label="Tambah pukulan di sini"
              onClick={() => {
                const fi = frameAt(r, t);
                const id = newHitId();
                update((n) => {
                  n.hits.push({ id, frame: fi, t: n.frames[fi].t, player: nearestPlayer(n.tracks, fi, n.shuttle[fi]), type: 'drive', auto: false });
                });
                setSel(id);
              }}
            >
              +
            </button>
          </div>
        </div>

        <div className="an-timeline" ref={strip}>
          <div className="an-track" style={{ width: span * PX + 32 }} onClick={(e) => {
            const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            go(t0 + (e.clientX - rect.left - 16) / PX);
          }}>
            {Array.from({ length: Math.floor(span) + 1 }, (_, s) => (
              <span key={s} className="an-tick" style={{ left: 16 + s * PX }}>
                {s % 5 === 0 ? mmss(t0 + s) : ''}
              </span>
            ))}
            {r.hits.map((h) => (
              <button
                key={h.id}
                className={`an-mark${h.id === sel ? ' on' : ''}${h.auto ? '' : ' manual'}`}
                style={{ left: 16 + (h.t - t0) * PX, background: PLAYER_COLORS[h.player % 4] }}
                onClick={(e) => {
                  e.stopPropagation();
                  setSel(h.id);
                  go(h.t);
                }}
                aria-label={`${r.names[h.player]} ${shotLabel(r.sport, h.type)}`}
              >
                {h.player + 1}
              </button>
            ))}
            <span className="an-head-line" style={{ left: 16 + (t - t0) * PX }} />
          </div>
        </div>

        <div className="an-fixbar">
          <button
            className={`btn btn-sm ${fixPos ? 'btn-dark' : 'btn-ghost'}`}
            onClick={() => {
              video.current?.pause();
              setFixPos(!fixPos);
            }}
          >
            {fixPos ? 'Selesai koreksi' : 'Koreksi posisi pemain'}
          </button>
          {anchors.length > 0 && (
            <>
              <span className="tiny mute">{anchors.length} titik terkunci</span>
              <button className="btn btn-ghost btn-xs" onClick={() => retrack([])}>
                Hapus kunci
              </button>
            </>
          )}
        </div>
        {fixPos && (
          <div className="banner banner-lime small">
            <span>
              Hentikan video di frame yang titiknya salah, lalu geser penanda ke <b>kaki pemain</b>. Posisi terkunci 🔒 dan jalur pemain dihitung ulang otomatis.
            </span>
          </div>
        )}

        <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => go(t - dt)} aria-label="Mundur 1 frame">
            ‹
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => go(t - 1)}>
            −1
          </button>
          <button className="btn btn-dark an-play" onClick={() => (playing ? video.current?.pause() : video.current?.play())} aria-label={playing ? 'Jeda' : 'Putar'}>
            {playing ? '❚❚' : '▶'}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => go(t + 1)}>
            +1
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => go(t + dt)} aria-label="Maju 1 frame">
            ›
          </button>
          <button className="btn btn-ghost btn-sm num" onClick={() => setRate(rate === 1 ? 0.5 : rate === 0.5 ? 0.25 : 1)}>
            {rate}x
          </button>
        </div>
        <div className="center tiny mute num">{mmss(t, true)}</div>
        </div>
        <div className="stack c2">

        {selected ? (
          <div className="card card-surface stack" style={{ gap: 10 }}>
            <div className="row-between">
              <b>Pukulan di {mmss(selected.t, true)}</b>
              <span className="chip tiny">{selected.auto ? `Mesin · ${Math.round((selected.conf ?? 0) * 100)}%` : 'Manual'}</span>
            </div>
            <label className="field">
              <span className="label">Pemukul</span>
              <select
                className="select"
                value={selected.player}
                onChange={(e) =>
                  update((n) => {
                    const h = n.hits.find((x) => x.id === selected.id)!;
                    h.player = Number(e.target.value);
                  })
                }
              >
                {r.names.map((nm, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {nm}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Jenis pukulan</span>
              <select
                className="select"
                value={selected.type}
                onChange={(e) => {
                  locked.current.add(selected.id);
                  update((n) => {
                    const h = n.hits.find((x) => x.id === selected.id)!;
                    h.type = e.target.value as typeof h.type;
                  });
                }}
              >
                {SHOT_TYPES[r.sport].map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-danger btn-sm" onClick={() => (update((n) => (n.hits = n.hits.filter((h) => h.id !== selected.id))), setSel(null))}>
              Bukan pukulan
            </button>
          </div>
        ) : null}

        <div className="an-legend">
          {r.names.map((nm, i) => (
            <span key={i} className="an-legend-item small">
              <i style={{ background: PLAYER_COLORS[i % 4] }} />
              {i + 1}. {nm} <b className="num">{counts[i]}</b>
            </span>
          ))}
        </div>
        {r.teamSize === 2 && (
          <div className="row wrap" style={{ gap: 8 }}>
            {[0, 2].map((a) => (
              <button key={a} className="btn btn-ghost btn-xs" onClick={() => update((n) => swapSlots(n.tracks, n.hits, a, a + 1))}>
                <Swap size={14} /> Tukar {r.names[a]} ↔ {r.names[a + 1]}
              </button>
            ))}
          </div>
        )}
        <div className="tiny mute">Label nama tertukar? Tekan tukar supaya posisi & pukulan pindah ke pemain yang benar.</div>
        </div>
      </div>

      <div className="row">
        <button className="btn btn-ghost" onClick={onBack}>
          Ulangi lapangan
        </button>
        <button className="btn btn-primary btn-lg grow" onClick={onNext}>
          Sudah benar, lihat hasil
        </button>
      </div>
    </div>
  );
}

/* ---------------- 5. Hasil ---------------- */

function ResultStep({
  src,
  r,
  setR,
  patch,
  end,
  onBack,
  from,
}: {
  src: string;
  r: Result;
  setR: (r: Result) => void;
  patch: (x: Partial<Result>) => void;
  end: number; onBack: () => void; from?: Setup['from'] }) {
  const toast = useToast();
  const st = useMemo(() => summarize(r.frames, r.tracks, r.hits, r.sport, r.teamSize, r.weights), [r]);
  // Perkiraan kecepatan kok/bola: tercepat keseluruhan & per pemain.
  const fastest = useMemo(() => {
    const sp = speedsOf(r);
    let best: { kmh: number; hit: (typeof r.hits)[number] } | null = null;
    const perPlayer = r.names.map(() => 0);
    for (const h of r.hits) {
      const v = sp.get(h.id)?.kmh;
      if (v === undefined) continue;
      perPlayer[h.player] = Math.max(perPlayer[h.player], v);
      if (!best || v > best.kmh) best = { kmh: v, hit: h };
    }
    return { best, perPlayer };
  }, [r]);
  const [layout, setLayout] = useState<'portrait' | 'landscape'>('portrait');
  const [showKcal, setShowKcal] = useState(true);
  // Gaya video pilihan pengguna (diingat di perangkat ini).
  const hq = !!r.hq;
  const [vs, setVs] = useState<ExportStyle>(() => loadStyle(hq));
  const setV = (p: Partial<ExportStyle>) =>
    setVs((cur) => {
      const n = { ...cur, ...p };
      saveStyle(n, hq);
      return n;
    });
  const styled = useMemo<Result>(() => ({ ...r, style: vs }), [r, vs]);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(0);
  const [out, setOut] = useState<{ url: string; blob: Blob; mime: string; info?: Mp4Info } | null>(null);
  const signal = useRef({ cancelled: false });
  const heat = useRef<HTMLCanvasElement>(null);
  const supported = !!recorderMime();

  useEffect(() => () => void (out && URL.revokeObjectURL(out.url)), [out]);

  useEffect(() => {
    const c = heat.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    drawMiniCourt(ctx, { ...r, tracks: [] }, 0, 0, 0, c.width, c.height);
    const spec = COURTS[r.sport];
    const s = Math.min((c.width - 20) / spec.W, (c.height - 20) / spec.L);
    const ox = (c.width - spec.W * s) / 2;
    const oy = (c.height - spec.L * s) / 2;
    r.tracks.forEach((t, i) => {
      ctx.fillStyle = PLAYER_COLORS[i % 4] + '33';
      smoothCourt(t).forEach((p, k) => {
        if (!p || k % 2) return;
        ctx.beginPath();
        ctx.arc(ox + p.x * s, oy + p.y * s, 5, 0, Math.PI * 2);
        ctx.fill();
      });
    });
  }, [r]);

  const make = async () => {
    let audio: AudioContext | null = null;
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      audio = AC ? new AC() : null;
      // Diaktifkan langsung di dalam ketukan (syarat iPhone untuk suara).
      void audio?.resume().catch(() => {});
    } catch {
      audio = null;
    }
    signal.current = { cancelled: false };
    setBusy(true);
    setProg(0);
    if (out) URL.revokeObjectURL(out.url);
    setOut(null);
    try {
      // Utama: MP4 standar (H.264 + AAC, 30 fps konstan, faststart) yang diterima Instagram.
      // Cadangan untuk browser tanpa WebCodecs: rekaman MediaRecorder.
      const codec = await mp4Codec(layout === 'portrait' ? 720 : 1280, layout === 'portrait' ? 1280 : 720);
      const res = codec
        ? await exportMp4({ src, r: styled, layout, showKcal, end, codec, onProgress: setProg, signal: signal.current })
        : await exportVideo({ src, r: styled, layout, showKcal, end, onProgress: setProg, signal: signal.current, audio });
      setOut({ url: URL.createObjectURL(res.blob), ...res });
    } catch (e) {
      if ((e as Error).message !== 'Dibatalkan') toast((e as Error).message, true);
    } finally {
      setBusy(false);
      audio?.close().catch(() => {});
    }
  };

  const ext = out?.mime.includes('mp4') ? 'mp4' : 'webm';
  const fileName = `ai-match-analysis-${layout === 'portrait' ? '9x16' : '16x9'}.${ext}`;
  const share = async () => {
    if (!out) return;
    const file = new File([out.blob], fileName, { type: out.blob.type });
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: 'AI Match Analysis · Wins Court' });
      } catch {
        /* dibatalkan */
      }
    } else download();
  };
  const download = () => {
    if (!out) return;
    const a = document.createElement('a');
    a.href = out.url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="stack-lg wcols">
      <div className="card card-dark stack full">
        <div className="row-between">
          <div>
            <div className="eyebrow" style={{ color: 'var(--lime)' }}>
              Hasil analisis
            </div>
            <div className="small" style={{ opacity: 0.75 }}>
              {mmss(st.duration)} video · {r.hits.length} pukulan · {st.rallies} reli
            </div>
          </div>
        </div>
        <div className="an-kpis">
          <div>
            <b className="num">{r.hits.length}</b>
            <span>pukulan</span>
          </div>
          <div>
            <b className="num">{st.rallies}</b>
            <span>reli</span>
          </div>
          <div>
            <b className="num">{st.longestRally}</b>
            <span>reli terpanjang</span>
          </div>
        </div>
        {fastest.best && (
          <div className="small" style={{ opacity: 0.85 }}>
            Pukulan tercepat <b style={{ color: 'var(--lime)' }}>{Math.round(fastest.best.kmh)} km/j</b> · {r.names[fastest.best.hit.player]} (
            {shotLabel(r.sport, fastest.best.hit.type)}) · <span style={{ opacity: 0.7 }}>perkiraan rata-rata mendatar</span>
          </div>
        )}
      </div>

      {st.players.some((p) => p.coverage < 40) && (
        <div className="full banner banner-warn small">
          Sebagian pemain jarang terlacak, jadi jarak & kalori bisa terlalu kecil. Pastikan seluruh badan pemain terlihat, kamera diam, dan keempat titik
          lapangan pas.
        </div>
      )}

      <div className="an-players full">
        {st.players.map((p, i) => (
          <div key={i} className="card stack" style={{ gap: 10 }}>
            <div className="row-between">
              <span className="row" style={{ gap: 8 }}>
                <i className="an-dot" style={{ background: PLAYER_COLORS[i % 4] }} />
                <b>{r.names[i]}</b>
              </span>
              <span className="tiny mute">{i < r.teamSize ? 'dekat kamera' : 'sisi jauh'}</span>
            </div>
            <div className="an-stat3">
              <div>
                <b className="num">{p.hits}</b>
                <span>pukulan</span>
              </div>
              <div>
                <b className="num">{fmt1(p.distance)}</b>
                <span>meter lari</span>
              </div>
              <div>
                <b className="num">{fmt1(p.kcal)}</b>
                <span>
                  kkal ·{' '}
                  <input
                    className="an-weight num"
                    type="number"
                    inputMode="numeric"
                    min={30}
                    max={150}
                    value={r.weights[i]}
                    onChange={(e) => {
                      const w = [...r.weights];
                      w[i] = Math.max(30, Math.min(150, Number(e.target.value) || 65));
                      setR({ ...r, weights: w });
                    }}
                    aria-label="Berat badan (kg)"
                  />
                  kg
                </span>
              </div>
            </div>
            <div className="an-zones">
              <span style={{ width: `${p.zones.depan}%` }} className="z1" />
              <span style={{ width: `${p.zones.tengah}%` }} className="z2" />
              <span style={{ width: `${p.zones.belakang}%` }} className="z3" />
            </div>
            <div className="tiny mute row wrap" style={{ gap: 10 }}>
              <span>
                <i className="an-zdot z1" /> Depan {Math.round(p.zones.depan)}%
              </span>
              <span>
                <i className="an-zdot z2" /> Tengah {Math.round(p.zones.tengah)}%
              </span>
              <span>
                <i className="an-zdot z3" /> Belakang {Math.round(p.zones.belakang)}%
              </span>
            </div>
            {p.hits > 0 && (
              <div className="row wrap" style={{ gap: 6 }}>
                {Object.entries(p.byType).map(([k, n]) => (
                  <span key={k} className="chip tiny">
                    {shotLabel(r.sport, k as never)} <b>{n}</b>
                  </span>
                ))}
              </div>
            )}
            <div className="tiny whisper">
              Lari maks {fmt1(p.maxSpeed)} m/s{fastest.perPlayer[i] ? ` · pukulan tercepat ±${Math.round(fastest.perPlayer[i])} km/j` : ''} · terlacak {Math.round(p.coverage)}% waktu
            </div>
          </div>
        ))}
      </div>

      <div className="card stack">
        <h3>Peta gerak</h3>
        <canvas ref={heat} width={220} height={r.sport === 'badminton' ? 440 : 420} className="an-heat" />
        <div className="an-legend center" style={{ justifyContent: 'center' }}>
          {r.names.map((nm, i) => (
            <span key={i} className="an-legend-item small">
              <i style={{ background: PLAYER_COLORS[i % 4] }} />
              {nm}
            </span>
          ))}
        </div>
      </div>

      <div className="card stack">
        <h3>Simpan video</h3>
        <RankingPicker r={r} patch={patch} from={from} />
        <p className="small mute">Video dengan nama pemain, label pukulan & statistik bergaya Wins Court — siap untuk Instagram, TikTok, atau WhatsApp.</p>
        <Seg
          value={layout}
          onChange={setLayout}
          options={[
            { v: 'portrait', label: 'Reels 9:16' },
            { v: 'landscape', label: 'Lebar 16:9' },
          ]}
        />
        <StylePreview src={src} r={styled} layout={layout} showKcal={showKcal} />
        <VideoStyleEditor vs={vs} setV={setV} sport={r.sport} hq={hq} />
        <VarEditor r={r} vs={vs} setV={setV} />
        <Switch on={showKcal} onChange={setShowKcal} label="Tampilkan kalori" hint="Perkiraan dari jarak lari & berat badan" />
        <button type="button" className="btn btn-ghost btn-xs" style={{ alignSelf: 'flex-start' }} onClick={() => setV(hq ? DEFAULT_STYLE : { ...DEFAULT_STYLE, ball: 'off' })}>
          Kembalikan gaya bawaan
        </button>
        {!supported && <div className="banner banner-warn small">Browser ini belum mendukung perekaman video. Coba Chrome atau Safari versi terbaru.</div>}
        {busy ? (
          <>
            <div className="an-bar">
              <span style={{ width: `${Math.round(prog * 100)}%` }} />
            </div>
            <div className="row-between small">
              <span className="mute">Menyusun video… jangan tutup halaman</span>
              <button className="btn btn-ghost btn-xs" onClick={() => (signal.current.cancelled = true)}>
                Batal
              </button>
            </div>
          </>
        ) : (
          <button className="btn btn-primary btn-lg btn-block" disabled={!supported} onClick={make}>
            Buat video {layout === 'portrait' ? '9:16' : '16:9'}
          </button>
        )}
        {out && (
          <div className="stack">
            <video src={out.url} controls playsInline className={`an-out ${layout}`} />
            <div className="tiny mute center">
              {(out.blob.size / 1_048_576).toFixed(1).replace('.', ',')} MB · {ext.toUpperCase()}
              {out.info && (
                <>
                  {' '}
                  · H.264 · {out.info.audio ? 'AAC' : 'tanpa suara'} · {out.info.fps} fps · {out.info.width}×{out.info.height}
                </>
              )}
            </div>
            {out.info ? (
              <div className="banner banner-lime small">
                <span>
                  ✓ Format MP4 standar, siap diunggah ke Instagram Story/Reels, TikTok, dan WhatsApp.
                  {out.info.duration > 60 && ' Story Instagram maksimal 60 detik per bagian; Instagram akan membaginya otomatis.'}
                </span>
              </div>
            ) : (
              <div className="banner banner-warn small">
                <span>
                  Browser ini belum mendukung pembuatan MP4 standar, jadi video dibuat dengan perekaman biasa{ext === 'webm' ? ' (WebM, tidak diterima Instagram)' : ''}. Untuk hasil yang pasti diterima Instagram, pakai Chrome atau Safari versi terbaru.
                </span>
              </div>
            )}
            <div className="row">
              <button className="btn btn-ghost grow" onClick={download}>
                <Download size={18} /> Unduh
              </button>
              <button className="btn btn-dark grow" onClick={share}>
                <Share size={18} /> Bagikan
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="row full">
        <button className="btn btn-ghost" onClick={onBack}>
          Periksa lagi
        </button>
        {from ? (
          <Link className="btn btn-dark grow" to={`/s/${from.slug}`}>
            Kembali ke sesi
          </Link>
        ) : (
          <Link className="btn btn-dark grow" to="/">
            Ke beranda
          </Link>
        )}
      </div>
      <p className="tiny whisper center full">
        Beta: angka adalah perkiraan mesin dari video dan bisa meleset, terutama bila pemain tertutup atau kamera bergerak.
      </p>
    </div>
  );
}

/* ---------------- peringkat sesi untuk overlay video ---------------- */

const norm = (s: string) => s.trim().toLowerCase().replace(/s+/g, ' ');

function RankingPicker({ r, patch, from }: { r: Result; patch: (x: Partial<Result>) => void; from?: Setup['from'] }) {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [on, setOn] = useState(false);
  const [slug, setSlug] = useState<string>(from?.slug ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = useMemo(() => new Set(r.names.map(norm)), [r.names]);

  useEffect(() => {
    api
      .me()
      .then((m) => {
        const list = [...m.sessions].sort((a, b) => b.start.localeCompare(a.start));
        setSessions(list);
        setSlug((cur) => cur || list[0]?.slug || '');
      })
      .catch(() => setSessions([]));
  }, []);

  useEffect(() => {
    if (!on || !slug) {
      patch({ ranking: null });
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .session(slug)
      .then(({ session: s }) => {
        if (!alive) return;
        const rows = playerStandings(s).map((x, i) => ({
          rank: i + 1,
          name: x.name,
          played: x.played,
          won: x.won,
          lost: x.lost,
          total: x.total,
          inMatch: names.has(norm(x.name)),
        }));
        const ranking: Ranking = { session: s.name, sortBy: s.settings.sortBy === 'wins' ? 'wins' : 'points', rows };
        patch({ ranking });
      })
      .catch((e) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, slug, names]);

  const rk = r.ranking;
  const shown = 5;
  return (
    <div className="stack an-rank-pick">
      <Switch on={on} onChange={setOn} label="Tampilkan peringkat di video" hint="5 besar dari sesi milikmu (opsional)" />
      {on && (
        <label className="field">
          <span className="label">Ambil dari sesi</span>
          <select className="select" value={slug} onChange={(e) => setSlug(e.target.value)} disabled={!sessions}>
            {(sessions ?? []).map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name} · {new Date(s.start).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}
              </option>
            ))}
          </select>
        </label>
      )}
      {on && sessions && sessions.length === 0 && <div className="tiny mute">Belum ada sesi milikmu. Buat sesi dulu supaya peringkatnya bisa ditampilkan di video.</div>}
      {loading && <div className="tiny mute">Memuat peringkat…</div>}
      {error && <div className="banner banner-danger small">{error}</div>}
      {on && rk && !loading && (
        <>
          {rk.rows.length === 0 ? (
            <div className="tiny mute">Sesi ini belum punya pertandingan selesai.</div>
          ) : (
            <ol className="an-rank">
              {rk.rows.slice(0, shown).map((x) => (
                <li key={x.rank} className={x.inMatch ? 'me' : ''}>
                  <span className={`an-rank-n${x.rank <= 3 ? ' top' : ''}`}>{x.rank}</span>
                  <span className="grow">{x.name}</span>
                  <span className="tiny mute num">
                    {x.won}-{x.lost}
                  </span>
                  <b className="num">{rk.sortBy === 'wins' ? x.won : x.total}</b>
                </li>
              ))}
            </ol>
          )}
          <div className="tiny mute">Nama pemain match ini ditandai lime. Bila di luar 5 besar, tetap ditampilkan di baris terakhir video.</div>
        </>
      )}
    </div>
  );
}

/* ---------------- gaya video (kustomisasi pengguna) ---------------- */

const STYLE_KEY = 'mwc.vstyle';
/**
 * Animasi kok/bola diingat terpisah per mode akurasi. Di akurasi normal posisi kok sering meleset,
 * jadi bawaannya MATI; pengguna tetap bisa menyalakannya.
 */
type SavedStyle = Partial<ExportStyle> & { ballNormal?: ExportStyle['ball'] };
function readSaved(): SavedStyle {
  try {
    return JSON.parse(localStorage.getItem(STYLE_KEY) ?? '{}') as SavedStyle;
  } catch {
    return {};
  }
}
function loadStyle(hq: boolean): ExportStyle {
  const { ballNormal, ...saved } = readSaved();
  const s = { ...DEFAULT_STYLE, ...saved };
  return hq ? s : { ...s, ball: ballNormal ?? 'off' };
}
function saveStyle(s: ExportStyle, hq: boolean) {
  const prev = readSaved();
  const next: SavedStyle = hq ? { ...s, ballNormal: prev.ballNormal } : { ...s, ball: prev.ball ?? DEFAULT_STYLE.ball, ballNormal: s.ball };
  // Pukulan yang disorot Cek VAR khusus video ini → tidak diingat untuk video lain.
  delete next.varHit;
  try {
    localStorage.setItem(STYLE_KEY, JSON.stringify(next));
  } catch {
    /* mode privat */
  }
}

function OptChips<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { v: T; label: string }[] }) {
  return (
    <div className="an-chips" role="radiogroup">
      {options.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={o.v === value} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const THEME_OPTS: { v: ExportStyle['theme']; label: string; bg: string; accent: string; text: string }[] = [
  { v: 'dark', label: 'Gelap', bg: '#0E1714', accent: '#C6FF3D', text: '#fff' },
  { v: 'light', label: 'Terang', bg: '#FAFAF7', accent: '#3F6B0F', text: '#0E1714' },
  { v: 'glass', label: 'Kaca', bg: 'linear-gradient(135deg,#7f99a8,#1f7a57)', accent: '#C6FF3D', text: '#fff' },
  { v: 'neon', label: 'Neon', bg: '#060814', accent: '#00E5FF', text: '#fff' },
];

function VideoStyleEditor({ vs, setV, sport, hq }: { vs: ExportStyle; setV: (p: Partial<ExportStyle>) => void; sport: Sport; hq: boolean }) {
  const ball = sport === 'padel' ? 'bola' : 'kok';
  return (
    <div className="stack an-style">
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">Gaya tampilan</span>
        <div className="an-themes">
          {THEME_OPTS.map((t) => (
            <button key={t.v} type="button" className={vs.theme === t.v ? 'on' : ''} onClick={() => setV({ theme: t.v })} aria-pressed={vs.theme === t.v}>
              <span className="an-swatch" style={{ background: t.bg }}>
                <i style={{ background: t.accent }} />
                <em style={{ background: t.text }} />
              </span>
              <b>{t.label}</b>
            </button>
          ))}
        </div>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">Animasi pemain</span>
        <OptChips
          value={vs.player}
          onChange={(v) => setV({ player: v })}
          options={[
            { v: 'modern', label: 'Modern' },
            { v: 'ring', label: 'Cincin' },
            { v: 'spotlight', label: 'Sorotan' },
            { v: 'arrow', label: 'Panah' },
            { v: 'off', label: 'Mati' },
          ]}
        />
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">Animasi {ball}</span>
        <OptChips
          value={vs.ball}
          onChange={(v) => setV({ ball: v })}
          options={[
            { v: 'tail', label: 'Ekor' },
            { v: 'comet', label: 'Komet' },
            { v: 'dots', label: 'Titik' },
            { v: 'off', label: 'Mati' },
          ]}
        />
        {!hq && (
          <span className="tiny mute">
            Bawaan mati di akurasi normal karena posisi {ball} sering meleset. Untuk animasi {ball} yang tepat, proses dengan mode akurasi tinggi.
          </span>
        )}
      </div>
      <Switch
        on={vs.speed}
        onChange={(v) => setV({ speed: v })}
        label={`Tampilkan kecepatan ${ball}`}
        hint="Perkiraan rata-rata mendatar (km/j) dari jarak & waktu terbang — bukan kecepatan puncak"
      />
      <Switch on={vs.bounce} onChange={(v) => setV({ bounce: v })} label={`Efek ${ball} memantul`} hint={`Riak di lantai saat ${ball} jatuh${sport === 'padel' ? ' atau memantul di lantai/kaca' : ''}`} />
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">Efek raket kena {ball}</span>
        <OptChips
          value={vs.hitFx}
          onChange={(v) => setV({ hitFx: v })}
          options={[
            { v: 'flash', label: 'Kilatan' },
            { v: 'burst', label: 'Ledakan' },
            { v: 'off', label: 'Mati' },
          ]}
        />
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">Label jenis pukulan</span>
        <Seg
          value={vs.shotPos}
          onChange={(v) => setV({ shotPos: v })}
          options={[
            { v: 'panel', label: 'Di atas (panel)' },
            { v: 'video', label: 'Di dalam video' },
          ]}
        />
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">Bahasa di video</span>
        <Seg
          value={vs.lang}
          onChange={(v) => setV({ lang: v })}
          options={[
            { v: 'id', label: 'Indonesia' },
            { v: 'en', label: 'English' },
          ]}
        />
      </div>
    </div>
  );
}

/** Pratinjau satu frame video hasil dengan gaya terpilih (langsung berubah saat pengaturan diganti). */
function StylePreview({ src, r, layout, showKcal }: { src: string; r: Result; layout: 'portrait' | 'landscape'; showKcal: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const t0 = r.frames[0]?.t ?? r.start;
  const t1 = r.frames[r.frames.length - 1]?.t ?? t0;
  const [t, setT] = useState(() => Math.min(t1, (r.hits[0]?.t ?? t0 + 0.5) + 0.12));
  const [ready, setReady] = useState(false);
  // Pratinjau Cek VAR: frame beku analisis (lapangan 3D + angka) di pukulan yang disorot.
  const varOn = !!r.style?.var && r.style.var !== 'off';
  const [varView, setVarView] = useState(false);
  const plan = useMemo(() => (varOn ? varPlan(r, t1 + 1) : null), [r, varOn, t1]);
  useEffect(() => {
    if (!varOn) setVarView(false);
  }, [varOn]);

  const draw = useCallback(() => {
    const v = video.current;
    const c = canvas.current;
    if (!v || !c || !ready) return;
    const W = layout === 'portrait' ? 720 : 1280;
    const H = layout === 'portrait' ? 1280 : 720;
    if (c.width !== W) c.width = W;
    if (c.height !== H) c.height = H;
    const ctx = c.getContext('2d')!;
    if (varView && plan) drawVarFrame(ctx, v, r, { phase: 'freeze', t: plan.hit.t, p: 0.8 }, plan, layout, showKcal);
    else drawExportFrame(ctx, v, r, frameAt(r, t), layout, showKcal, t);
  }, [r, layout, showKcal, t, ready, varView, plan]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let alive = true;
    (async () => {
      if (v.readyState < 2) await new Promise((res) => v.addEventListener('loadeddata', res, { once: true }));
      await seek(v, t);
      if (alive) setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [t]);
  useEffect(() => {
    draw();
  }, [draw]);

  const nextHit = r.hits.find((h) => h.t > t + 0.2) ?? r.hits[0];
  return (
    <div className="stack an-preview-wrap" style={{ gap: 8 }}>
      {plan && (
        <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
          <button
            type="button"
            className={`btn btn-xs ${varView ? 'btn-dark' : 'btn-ghost'}`}
            onClick={() => {
              if (!varView) setT(plan.hit.t);
              setVarView(!varView);
            }}
          >
            {varView ? '✓ Pratinjau Cek VAR' : 'Lihat pratinjau Cek VAR'}
          </button>
        </div>
      )}
      <canvas ref={canvas} className={`an-style-preview ${layout}`} />
      <video ref={video} src={src} muted playsInline preload="auto" className="an-hidden-video" />
      <input type="range" min={t0} max={t1} step={1 / 15} value={t} onChange={(e) => setT(Number(e.target.value))} aria-label="Waktu pratinjau" />
      <div className="row-between tiny mute">
        <span>Pratinjau di {mmss(t, true)}</span>
        {nextHit && (
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setT(Math.min(t1, nextHit.t + 0.12))}>
            Ke pukulan berikutnya
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------- model heavy (unduh sendiri) ---------------- */

/** Pilihan model AI paling teliti untuk mode akurasi tinggi: diunduh sekali atas pilihan pengguna. */
function HeavyModel() {
  const toast = useToast();
  const [state, setState] = useState<'checking' | 'none' | 'downloading' | 'ready'>('checking');
  const [prog, setProg] = useState(0);
  const [use, setUseState] = useState(loadUseHeavy);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    heavyReady().then((ok) => setState(ok ? 'ready' : 'none'));
    return () => abort.current?.abort();
  }, []);
  const setUse = (v: boolean) => {
    setUseState(v);
    try {
      localStorage.setItem(HEAVY_KEY, v ? '1' : '0');
    } catch {
      /* mode privat */
    }
  };
  const download = async () => {
    abort.current = new AbortController();
    setState('downloading');
    setProg(0);
    try {
      await downloadHeavy(setProg, abort.current.signal);
      setState('ready');
      setUse(true);
      toast('Model heavy tersimpan di HP ini');
    } catch (e) {
      setState('none');
      if ((e as Error).name !== 'AbortError') toast((e as Error).message || 'Gagal mengunduh model', true);
    }
  };
  return (
    <div className="card card-surface card-tight stack" style={{ gap: 8 }}>
      <div className="row-between" style={{ alignItems: 'flex-start' }}>
        <div className="grow">
          <b className="small">Model AI paling teliti (heavy)</b>
          <div className="tiny mute">
            Lebih akurat untuk pemain jauh, kecil, atau tertutup net. Ukuran ±30 MB, diunduh sekali lalu disimpan di HP. Proses ±40–60% lebih lama.
          </div>
        </div>
        {state === 'ready' && (
          <button type="button" role="switch" aria-checked={use} aria-label="Pakai model heavy" className={`switch${use ? ' on' : ''}`} onClick={() => setUse(!use)} />
        )}
      </div>
      {state === 'checking' && <div className="tiny mute">Memeriksa model…</div>}
      {state === 'none' && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={download}>
          <Download size={16} /> Unduh model heavy (±30 MB)
        </button>
      )}
      {state === 'downloading' && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="an-bar">
            <span style={{ width: `${Math.round(prog * 100)}%` }} />
          </div>
          <div className="row-between tiny mute">
            <span>Mengunduh… {Math.round(prog * 100)}%</span>
            <button type="button" className="linkbtn tiny" onClick={() => abort.current?.abort()}>
              Batal
            </button>
          </div>
        </div>
      )}
      {state === 'ready' && (
        <div className="row-between tiny mute">
          <span>{use ? '✓ Dipakai saat proses akurasi tinggi' : 'Tersimpan, tidak dipakai'}</span>
          <button
            type="button"
            className="linkbtn tiny"
            onClick={async () => {
              await removeHeavy();
              setState('none');
              toast('Model heavy dihapus dari HP ini');
            }}
          >
            Hapus dari HP
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Cek VAR: pengaturan ---------------- */

/** Pilihan tayangan ulang momen smes (Cek VAR / Sinematik) & pukulan yang disorot. */
function VarEditor({ r, vs, setV }: { r: Result; vs: ExportStyle; setV: (p: Partial<ExportStyle>) => void }) {
  const ball = r.sport === 'padel' ? 'bola' : 'kok';
  const speeds = useMemo(() => speedsOf(r), [r]);
  const auto = useMemo(() => pickVarHit({ ...r, style: { ...vs, varHit: null } }), [r, vs]);
  const mode = vs.var ?? 'off';
  const list = [...r.hits].sort((a, b) => a.t - b.t);
  return (
    <div className="stack an-style" style={{ gap: 8 }}>
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">Momen smes · Cek VAR</span>
        <OptChips
          value={mode}
          onChange={(v) => setV({ var: v })}
          options={[
            { v: 'off', label: 'Mati' },
            { v: 'var', label: 'Cek VAR' },
            { v: 'cinema', label: 'Sinematik' },
          ]}
        />
        <span className="tiny mute">
          Tayangan ulang ala siaran TV: video melambat dan berhenti tepat saat raket kena {ball}, lapangan jadi 3D dengan posisi pemain, titik jatuh &
          kecepatan, lalu smes dilepas gerak lambat. Video jadi ±7 detik lebih panjang. Angka = perkiraan AI.
        </span>
      </div>
      {mode !== 'off' && list.length > 0 && (
        <label className="field">
          <span className="label">Pukulan yang disorot</span>
          <select className="select" value={vs.varHit ?? ''} onChange={(e) => setV({ varHit: e.target.value || null })}>
            <option value="">Otomatis{auto ? ` · ${mmss(auto.t)} ${shotLabel(r.sport, auto.type)} ${r.names[auto.player] ?? ''}` : ''}</option>
            {list.map((h) => {
              const sp = speeds.get(h.id);
              return (
                <option key={h.id} value={h.id}>
                  {mmss(h.t)} · {shotLabel(r.sport, h.type)} · {r.names[h.player] ?? ''}
                  {sp ? ` · ${Math.round(sp.kmh)} km/j` : ''}
                </option>
              );
            })}
          </select>
        </label>
      )}
    </div>
  );
}
