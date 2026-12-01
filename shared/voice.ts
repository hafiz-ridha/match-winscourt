/**
 * Perintah suara wasit (Bahasa Indonesia & Inggris), mis. "Poin Fero", "Batal", "Selesai",
 * "Tukar sisi", "Servis Andi", "Skor". Nama pemain dicocokkan longgar karena pengenal suara
 * sering salah dengar nama (Fero → "ferro", "pero", "fero"). Murni tanpa DOM supaya bisa dites.
 */
import { scoreCallout, type ScoreState } from './scoring.ts';
import type { ScoreRules, Side } from './types.ts';

export type VoiceCmd =
  | { type: 'point'; side: Side; by: string }
  | { type: 'undo' }
  | { type: 'finish' }
  | { type: 'swap' }
  | { type: 'server'; side: Side; by: string }
  | { type: 'score' };

export interface VoiceTeams {
  a: string[];
  b: string[];
  /** Tim yang tampil di kiri layar (untuk "poin kiri/kanan"). */
  left: Side;
}

export const normText = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
/** Kemiripan kata (0–1), memaafkan huruf ganda & salah dengar kecil. */
const sim = (a: string, b: string) => {
  const x = a.replace(/(.)\1+/g, '$1');
  const y = b.replace(/(.)\1+/g, '$1');
  return 1 - lev(x, y) / Math.max(x.length, y.length, 1);
};

/** Skor kecocokan kalimat ucapan dengan satu nama pemain (kata terbaik). */
function nameScore(spoken: string[], name: string): number {
  const parts = normText(name).split(' ').filter((w) => w.length >= 2);
  if (!parts.length || !spoken.length) return 0;
  let best = 0;
  for (const w of spoken) for (const p of parts) best = Math.max(best, sim(w, p), p.startsWith(w) && w.length >= 3 ? 0.85 : 0);
  // Nama lengkap diucapkan utuh ("budi santoso") sedikit lebih yakin.
  if (parts.length > 1 && spoken.join(' ').includes(parts.join(' '))) best = Math.max(best, 1);
  return best;
}

const SIDE_WORDS: Record<string, (t: VoiceTeams) => Side> = {
  kiri: (t) => t.left,
  left: (t) => t.left,
  kanan: (t) => (t.left === 'a' ? 'b' : 'a'),
  right: (t) => (t.left === 'a' ? 'b' : 'a'),
};

/** Tentukan tim dari kata-kata sesudah "poin" / "servis": nama pemain, "kiri/kanan", atau "tim a/b". */
export function sideFromWords(words: string[], t: VoiceTeams): { side: Side; by: string } | null {
  if (!words.length) return null;
  const joined = words.join(' ');
  for (const [w, f] of Object.entries(SIDE_WORDS)) if (words.includes(w)) return { side: f(t), by: w };
  const m = joined.match(/\b(?:tim|team)\s+(a|b|satu|dua|1|2)\b/);
  if (m) return { side: m[1] === 'a' || m[1] === 'satu' || m[1] === '1' ? 'a' : 'b', by: `tim ${m[1]}` };
  const spoken = words.filter((w) => !['untuk', 'buat', 'for', 'to', 'ke', 'tim', 'team', 'nya', 'dong', 'ya'].includes(w));
  let best: { side: Side; by: string; s: number } | null = null;
  let second = 0;
  for (const side of ['a', 'b'] as const)
    for (const name of t[side]) {
      const s = nameScore(spoken, name);
      if (!best || s > best.s) {
        if (best && best.side !== side) second = Math.max(second, best.s);
        best = { side, by: name, s };
      } else if (side !== best.side) second = Math.max(second, s);
    }
  // Harus cukup mirip, dan jelas lebih mirip ke satu tim daripada tim lawan.
  if (!best || best.s < 0.6 || best.s - second < 0.12) return null;
  return { side: best.side, by: best.by };
}

/** Uraikan satu ucapan menjadi perintah, atau null bila tidak dikenali. */
export function parseVoice(text: string, t: VoiceTeams): VoiceCmd | null {
  const s = normText(text);
  if (!s) return null;
  const words = s.split(' ');
  if (/\b(batal|batalkan|undo|cancel|koreksi|hapus poin|salah)\b/.test(s)) return { type: 'undo' };
  if (/\b(tukar|ganti) sisi\b|\bswap\b|\bchange (sides|ends)\b/.test(s)) return { type: 'swap' };
  if (/\b(selesai|akhiri|finish|finished|end game|game over)\b/.test(s)) return { type: 'finish' };
  const sv = words.findIndex((w) => ['servis', 'serve', 'service', 'server'].includes(w));
  if (sv >= 0) {
    const r = sideFromWords(words.slice(sv + 1), t);
    if (r) return { type: 'server', ...r };
  }
  const pi = words.findIndex((w) => ['poin', 'point', 'poinnya', 'pointnya', 'angka'].includes(w));
  if (pi >= 0) {
    const r = sideFromWords(words.slice(pi + 1), t) ?? sideFromWords(words.slice(0, pi), t);
    if (r) return { type: 'point', ...r };
    return null;
  }
  if (/^(skor|score|berapa|ulang skor|skornya)\b/.test(s)) return { type: 'score' };
  return null;
}

/* ---------------- pengumuman skor (diucapkan aplikasi) ---------------- */


const nicer = (names: string, lang: 'id' | 'en') => names.replace(/_/g, ' ').replace(/\s*&\s*/g, lang === 'en' ? ' and ' : ' dan ');

/**
 * Kalimat yang diucapkan sesudah poin, gaya wasit: skor tim yang servis lebih dulu.
 * Badminton: "dua puluh, game point, delapan belas" · "empat belas sama" · "Game. Fero menang, 21 18".
 * Padel (game): "lima belas, nol" · "deuce" · "advantage Fero" · "Game Fero. 3, 2".
 */
export function announce(prev: ScoreState, st: ScoreState, rules: ScoreRules, server: Side, names: { a: string; b: string }, lang: 'id' | 'en'): string {
  const n = (s: Side) => nicer(s === 'a' ? names.a : names.b, lang);
  const num = (x: number) => (lang === 'en' && x === 0 ? 'love' : String(x));
  if (st.done) {
    const w = st.winner === 'a' || st.winner === 'b' ? st.winner : null;
    const sw = w === 'a' ? st.a : st.b;
    const sl = w === 'a' ? st.b : st.a;
    if (!w) return lang === 'en' ? `Game. Draw, ${st.a} all.` : `Selesai. Seri, ${st.a} sama.`;
    return lang === 'en' ? `Game. ${n(w)} win, ${sw}, ${sl}.` : `Game. ${n(w)} menang, ${sw}, ${sl}.`;
  }
  const call = scoreCallout(st, rules);
  if (rules.kind === 'rally' || rules.kind === 'points') {
    const s1 = server === 'a' ? st.a : st.b;
    const s2 = server === 'a' ? st.b : st.a;
    if (st.a === st.b) return lang === 'en' ? `${num(st.a)} all${call?.label === 'DEUCE' ? ', deuce' : ''}.` : `${st.a} sama${call?.label === 'DEUCE' ? ', deuce' : ''}.`;
    const mid = call && call.label !== 'DEUCE' ? `, ${rules.kind === 'rally' ? 'game point' : 'match point'}, ` : ', ';
    return `${num(s1)}${mid}${num(s2)}.`;
  }
  // Padel game/set: game baru dimenangkan?
  const games = (x: ScoreState) => (x.setGamesA ?? x.a) + (x.setGamesB ?? x.b) + x.sets.length * 100;
  if (games(st) > games(prev)) {
    const won: Side = (st.setGamesA ?? st.a) > (prev.setGamesA ?? prev.a) || st.sets.length > prev.sets.length ? 'a' : 'b';
    const ga = st.setGamesA ?? st.a;
    const gb = st.setGamesB ?? st.b;
    return lang === 'en' ? `Game ${n(won)}. ${ga}, ${gb}.` : `Game ${n(won)}. ${ga}, ${gb}.`;
  }
  if (call?.label === 'DEUCE' || call?.label === 'GOLDEN POINT') return call.label === 'DEUCE' ? 'Deuce.' : 'Golden point.';
  if (call?.label === 'ADVANTAGE' && call.side) return `Advantage ${n(call.side)}.`;
  const g1 = server === 'a' ? st.gameA : st.gameB;
  const g2 = server === 'a' ? st.gameB : st.gameA;
  const word = (g?: string) => (g === '0' ? (lang === 'en' ? 'love' : 'nol') : (g ?? '0'));
  const tail = call?.label === 'MATCH POINT' ? ', match point' : call?.label === 'GAME POINT' ? ', game point' : '';
  return `${word(g1)}, ${word(g2)}${tail}.`;
}
