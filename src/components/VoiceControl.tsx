import { useCallback, useEffect, useRef, useState } from 'react';
import { computeScore, type ScoreState } from '../../shared/scoring.ts';
import type { Match, ScoreRules, Side } from '../../shared/types.ts';
import { announce, parseVoice, type VoiceCmd } from '../../shared/voice.ts';

/**
 * Wasit pakai suara: ketuk mikrofon, lalu ucapkan "Poin <nama>", "Batal", "Selesai", "Tukar sisi",
 * "Servis <nama>", atau "Skor". Aplikasi mengumumkan skor dengan suara (gaya wasit).
 * Memakai pengenal & pembaca suara bawaan browser (Chrome / Safari) — tanpa server.
 */

type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
type RecCtor = new () => Rec;
const RecognitionCtor = (): RecCtor | null =>
  (window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor }).SpeechRecognition ??
  (window as unknown as { webkitSpeechRecognition?: RecCtor }).webkitSpeechRecognition ??
  null;

export const voiceSupported = () => typeof window !== 'undefined' && !!RecognitionCtor();

const LANG_KEY = 'mwc.voice.lang';
const SPEAK_KEY = 'mwc.voice.speak';
const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* mode privat */
    }
  },
};

export interface VoiceProps {
  match: Match;
  rules: ScoreRules;
  requireWinner?: boolean;
  namesA: string;
  namesB: string;
  server: Side;
  readOnly?: boolean;
  onPoint: (side: Side) => void;
  onUndo: () => void;
  onFinish: () => void;
  onSwap: () => void;
  onServer: (side: Side) => void;
}

export function VoiceControl(p: VoiceProps) {
  const [on, setOn] = useState(false);
  const [lang, setLangState] = useState<'id' | 'en'>(() => (store.get(LANG_KEY) === 'en' ? 'en' : 'id'));
  const [speakOn, setSpeakOn] = useState(() => store.get(SPEAK_KEY) !== '0');
  const [heard, setHeard] = useState<{ text: string; ok: boolean; note: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Rec | null>(null);
  const active = useRef(false);
  const speaking = useRef(false);
  // Nilai terbaru untuk dipakai di callback pengenal suara (tanpa membuat ulang pengenal).
  const latest = useRef(p);
  latest.current = p;
  const langRef = useRef(lang);
  langRef.current = lang;
  const speakRef = useRef(speakOn);
  speakRef.current = speakOn;

  const restart = useCallback(() => {
    if (!active.current || speaking.current) return;
    try {
      rec.current?.start();
    } catch {
      /* sudah berjalan */
    }
  }, []);

  /** Ucapkan teks; mikrofon dijeda supaya suara aplikasi tidak terbaca sebagai perintah. */
  const say = useCallback(
    (text: string) => {
      if (!speakRef.current || !('speechSynthesis' in window)) return;
      speaking.current = true;
      try {
        rec.current?.abort();
      } catch {
        /* */
      }
      const u = new SpeechSynthesisUtterance(text);
      const code = langRef.current === 'en' ? 'en' : 'id';
      u.lang = code === 'en' ? 'en-US' : 'id-ID';
      const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(code));
      if (v) u.voice = v;
      u.rate = 1.05;
      const done = () => {
        speaking.current = false;
        setTimeout(restart, 250);
      };
      u.onend = done;
      u.onerror = done;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    },
    [restart],
  );

  const scoreOf = (m: Match): ScoreState => computeScore(m, latest.current.rules, { requireWinner: latest.current.requireWinner });

  const run = useCallback(
    (cmd: VoiceCmd, text: string) => {
      const q = latest.current;
      const L = langRef.current;
      const st = scoreOf(q.match);
      const names = { a: q.namesA, b: q.namesB };
      const note = (s: string, ok = true) => setHeard({ text, ok, note: s });
      if (q.readOnly) return note(L === 'en' ? 'Scoring is locked' : 'Skor terkunci', false);
      switch (cmd.type) {
        case 'point': {
          if (st.done) {
            note(L === 'en' ? 'Match already finished' : 'Laga sudah selesai', false);
            return say(L === 'en' ? 'The match is finished. Say finish to save.' : 'Laga sudah selesai. Ucapkan selesai untuk menyimpan.');
          }
          q.onPoint(cmd.side);
          // Badminton: yang memenangkan reli berikutnya servis.
          let server = q.server;
          if (q.rules.kind === 'rally' && q.server !== cmd.side) {
            q.onServer(cmd.side);
            server = cmd.side;
          }
          const next = scoreOf({ ...q.match, events: [...q.match.events, cmd.side] });
          note(`${L === 'en' ? 'Point' : 'Poin'} ${cmd.by}`);
          return say(announce(st, next, q.rules, server, names, L));
        }
        case 'undo': {
          if (!q.match.events.length) return note(L === 'en' ? 'Nothing to undo' : 'Belum ada poin', false);
          q.onUndo();
          const next = scoreOf({ ...q.match, events: q.match.events.slice(0, -1) });
          note(L === 'en' ? 'Last point undone' : 'Poin terakhir dibatalkan');
          return say(`${L === 'en' ? 'Cancelled' : 'Batal'}. ${announce(next, next, q.rules, q.server, names, L)}`);
        }
        case 'finish':
          if (!st.done) {
            note(L === 'en' ? 'Score not finished yet' : 'Skor belum memenuhi aturan menang', false);
            return say(L === 'en' ? 'The score is not finished yet.' : 'Skor belum selesai.');
          }
          q.onFinish();
          note(L === 'en' ? 'Match saved' : 'Skor disimpan');
          return say(L === 'en' ? 'Match saved.' : 'Skor disimpan.');
        case 'swap':
          q.onSwap();
          note(L === 'en' ? 'Sides swapped' : 'Sisi ditukar');
          return say(L === 'en' ? 'Change ends.' : 'Tukar sisi.');
        case 'server':
          q.onServer(cmd.side);
          note(`${L === 'en' ? 'Service' : 'Servis'} ${cmd.by}`);
          return say(`${L === 'en' ? 'Service' : 'Servis'} ${cmd.by.replace(/_/g, ' ')}.`);
        case 'score':
          note(L === 'en' ? 'Score' : 'Skor');
          return say(announce(st, st, q.rules, q.server, names, L));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [say],
  );

  const stop = useCallback(() => {
    active.current = false;
    setOn(false);
    try {
      rec.current?.abort();
    } catch {
      /* */
    }
    rec.current = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }, []);

  const start = useCallback(() => {
    const Ctor = RecognitionCtor();
    if (!Ctor) {
      setError('Browser ini belum mendukung perintah suara. Pakai Chrome atau Safari versi terbaru.');
      return;
    }
    setError(null);
    const r = new Ctor();
    r.lang = langRef.current === 'en' ? 'en-US' : 'id-ID';
    r.continuous = true;
    r.interimResults = false;
    r.maxAlternatives = 4;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res.isFinal) continue;
        const q = latest.current;
        const teams = { a: q.namesA.split(/\s*&\s*/), b: q.namesB.split(/\s*&\s*/), left: (q.match.swapped ? 'b' : 'a') as Side };
        let cmd: VoiceCmd | null = null;
        let text = res[0]?.transcript ?? '';
        for (let k = 0; k < res.length && !cmd; k++) {
          cmd = parseVoice(res[k].transcript, teams);
          if (cmd) text = res[k].transcript;
        }
        if (cmd) run(cmd, text.trim());
        else
          setHeard({
            text: text.trim(),
            ok: false,
            note: langRef.current === 'en' ? 'Not recognised — say "point <name>"' : 'Tidak dikenali — ucapkan "poin <nama>"',
          });
      }
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setError('Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini di pengaturan browser.');
        stop();
      }
    };
    // Pengenal berhenti sendiri setelah hening → nyalakan lagi selama mode suara aktif.
    r.onend = () => setTimeout(restart, 200);
    rec.current = r;
    active.current = true;
    setOn(true);
    try {
      r.start();
    } catch {
      /* */
    }
    say(langRef.current === 'en' ? 'Voice referee on.' : 'Wasit suara aktif.');
  }, [restart, run, say, stop]);

  useEffect(() => stop, [stop]);

  const setLang = (l: 'id' | 'en') => {
    setLangState(l);
    store.set(LANG_KEY, l);
    if (active.current) {
      stop();
      setTimeout(() => start(), 300);
    }
  };

  if (p.readOnly) return null;
  return (
    <div className={`voice${on ? ' on' : ''}`}>
      <div className="voice-row">
        <button type="button" className={`voice-mic${on ? ' on' : ''}`} onClick={() => (on ? stop() : start())} aria-pressed={on} aria-label={on ? 'Matikan perintah suara' : 'Nyalakan perintah suara'}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
          {on && <span className="voice-wave" aria-hidden />}
        </button>
        <div className="voice-text">
          <b>{on ? (lang === 'en' ? 'Listening…' : 'Mendengarkan…') : 'Wasit suara'}</b>
          <span>{on ? (lang === 'en' ? 'Say "point <name>", "cancel", "finish"' : 'Ucapkan "poin <nama>", "batal", "selesai"') : 'Ketuk mikrofon, lalu ucapkan skornya'}</span>
        </div>
        <div className="voice-opts">
          <button type="button" className={lang === 'id' ? 'on' : ''} onClick={() => setLang('id')}>
            ID
          </button>
          <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>
            EN
          </button>
          <button
            type="button"
            className={speakOn ? 'on' : ''}
            onClick={() => {
              setSpeakOn(!speakOn);
              store.set(SPEAK_KEY, speakOn ? '0' : '1');
              if (speakOn && 'speechSynthesis' in window) speechSynthesis.cancel();
            }}
            title={speakOn ? 'Matikan suara pengumuman skor' : 'Nyalakan suara pengumuman skor'}
            aria-label="Suara pengumuman skor"
          >
            {speakOn ? '🔊' : '🔇'}
          </button>
        </div>
      </div>
      {heard && on && (
        <div className={`voice-heard${heard.ok ? ' ok' : ''}`}>
          <span>“{heard.text}”</span>
          <b>{heard.ok ? '✓ ' : ''}{heard.note}</b>
        </div>
      )}
      {error && <div className="banner banner-danger small">{error}</div>}
      {on && (
        <div className="voice-help tiny mute">
          {lang === 'en'
            ? '"point <name>" / "point left/right" · "cancel" · "finish" · "change ends" · "serve <name>" · "score"'
            : '"poin <nama>" / "poin kiri/kanan" · "batal" · "selesai" · "tukar sisi" · "servis <nama>" · "skor"'}
        </div>
      )}
    </div>
  );
}
