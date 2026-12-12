/**
 * Import peserta dari link Reclub (https://reclub.co/m/KODE).
 * Halaman Reclub dirender server (Nuxt): datanya ada di <script id="__NUXT_DATA__"> dalam format "devalue"
 * (array datar, nilai saling merujuk lewat indeks). Diambil: nama, gender, foto profil, status (ikut / cadangan).
 */
import { safePhoto } from '../shared/avatars.ts';
import { HttpError } from './actions.ts';

export interface ReclubPlayer {
  /** userId Reclub (untuk mencegah dobel saat import ulang). */
  rid: number;
  name: string;
  gender?: 'M' | 'F';
  /** Foto profil di assets.reclub.co (boleh dipakai lintas domain, CORS *). */
  photo?: string;
  /** joined = sudah ikut; waitlist = belum dikonfirmasi / daftar tunggu. */
  status: 'joined' | 'waitlist';
  host: boolean;
}

export interface ReclubMeet {
  code: string;
  name: string;
  start?: number;
  players: ReclubPlayer[];
}

/** Kode meet dari link (reclub.co/m/KODE) atau kode langsung. */
export function reclubCode(input: string): string | null {
  const t = String(input ?? '').trim();
  const m = t.match(/^(?:https?:\/\/)?(?:www\.)?reclub\.co\/m\/([A-Za-z0-9_-]{3,32})(?:[/?#].*)?$/i) ?? t.match(/^([A-Za-z0-9]{4,16})$/);
  return m ? m[1] : null;
}

/** Bongkar payload devalue Nuxt menjadi objek biasa. */
export function unflatten(arr: unknown[]): unknown {
  const memo = new Map<number, unknown>();
  const WRAP = new Set(['ShallowReactive', 'Reactive', 'Ref', 'ShallowRef', 'EmptyRef', 'EmptyShallowRef', 'NuxtError']);
  const h = (i: unknown, depth = 0): unknown => {
    if (typeof i !== 'number' || i < 0 || i >= arr.length || depth > 200) return undefined;
    if (memo.has(i)) return memo.get(i);
    const v = arr[i];
    if (Array.isArray(v)) {
      if (typeof v[0] === 'string' && WRAP.has(v[0])) {
        const r = h(v[1], depth + 1);
        memo.set(i, r);
        return r;
      }
      if (v[0] === 'Date') return v[1];
      const out: unknown[] = [];
      memo.set(i, out);
      for (const x of v) out.push(h(x, depth + 1));
      return out;
    }
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      memo.set(i, out);
      for (const [k, x] of Object.entries(v)) out[k] = h(x, depth + 1);
      return out;
    }
    return v;
  };
  return h(0);
}

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : {});

/** Ambil daftar peserta dari HTML halaman meet Reclub. */
export function parseReclub(html: string, code: string): ReclubMeet {
  const raw = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) throw new HttpError(422, 'Data peserta Reclub tidak ditemukan di halaman ini');
  let root: unknown;
  try {
    root = unflatten(JSON.parse(raw));
  } catch {
    throw new HttpError(422, 'Format halaman Reclub tidak dikenali');
  }
  const data = obj(obj(root).data);
  const entry = obj(data[`meet-${code}`] ?? Object.entries(data).find(([k]) => k.startsWith('meet-'))?.[1]);
  const meet = obj(entry.meet);
  const users = obj(entry.usersMap);
  const parts = Array.isArray(meet.participants) ? meet.participants : [];
  if (!meet.name && !parts.length) throw new HttpError(404, 'Meet Reclub tidak ditemukan atau bersifat privat');
  const players: ReclubPlayer[] = [];
  const seen = new Set<number>();
  for (const p of parts.map(obj)) {
    const rid = Number(p.referenceId);
    if (!Number.isFinite(rid) || seen.has(rid)) continue;
    const u = obj(users[String(rid)]);
    const name = String(u.name ?? u.username ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) continue;
    seen.add(rid);
    players.push({
      rid,
      name,
      gender: u.gender === 'F' ? 'F' : u.gender === 'M' ? 'M' : undefined,
      photo: safePhoto(u.imageUrl),
      status: Number(p.status) === 1 ? 'joined' : 'waitlist',
      host: !!p.isHost,
    });
  }
  return { code, name: String(meet.name ?? '').slice(0, 80), start: typeof meet.startDatetime === 'number' ? meet.startDatetime : undefined, players };
}

export async function fetchReclub(input: string): Promise<ReclubMeet> {
  const code = reclubCode(input);
  if (!code) throw new HttpError(400, 'Link Reclub tidak valid. Contoh: https://reclub.co/m/NKVROU');
  let res: Response;
  try {
    res = await fetch(`https://reclub.co/m/${encodeURIComponent(code)}`, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; match-wins-court)', accept: 'text/html' },
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new HttpError(502, 'Tidak bisa menghubungi Reclub. Coba lagi sebentar.');
  }
  if (res.status === 404) throw new HttpError(404, 'Meet Reclub tidak ditemukan');
  if (!res.ok) throw new HttpError(502, `Reclub membalas ${res.status}`);
  const html = await res.text();
  if (html.length > 3_000_000) throw new HttpError(422, 'Halaman Reclub terlalu besar');
  return parseReclub(html, code);
}
