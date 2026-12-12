/**
 * Set avatar chibi yang bisa dipilih pemain, dipisah per gender (putra hanya bisa memakai avatar putra, putri avatar putri).
 * Avatar dipakai di gambar lapangan, papan TV, podium, dan daftar pemain.
 * Warna ikat kepala / topi tetap mengikuti warna tim di lapangan, jadi identitas tim tidak hilang.
 */
export type HairStyle = 'short' | 'spiky' | 'mohawk' | 'bald' | 'bob' | 'long' | 'pony' | 'twin' | 'bun' | 'odango' | 'curly' | 'buzz' | 'hijab' | 'cap' | 'capPony';
export type Accessory = 'none' | 'glasses' | 'shades';
export type AvatarGender = 'M' | 'F';

export interface AvatarPreset {
  label: string;
  gender: AvatarGender;
  skin: string;
  hair: HairStyle;
  /** Warna rambut, atau warna hijab untuk gaya 'hijab'. Topi memakai warna tim. */
  color: string;
  /** 0 senyum, 1 kedip, 2 serius, 3 ceria, 4 santai */
  face: 0 | 1 | 2 | 3 | 4;
  acc: Accessory;
}

const SKIN = ['#fff3df', '#f8dcc0', '#e9bd96', '#cf9671', '#a36a48'];
const BLACK = '#2a211d';
const BROWN = '#6b4430';
const DARK = '#3b2a22';

export const AVATARS: AvatarPreset[] = [
  // ---------- putra ----------
  { label: 'Rambut pendek', gender: 'M', skin: SKIN[0], hair: 'short', color: BLACK, face: 0, acc: 'none' },
  { label: 'Rambut jabrik', gender: 'M', skin: SKIN[1], hair: 'spiky', color: BLACK, face: 3, acc: 'none' },
  { label: 'Topi tim', gender: 'M', skin: SKIN[3], hair: 'cap', color: BLACK, face: 2, acc: 'none' },
  { label: 'Rambut keriting', gender: 'M', skin: SKIN[3], hair: 'curly', color: DARK, face: 3, acc: 'none' },
  { label: 'Cepak', gender: 'M', skin: SKIN[4], hair: 'buzz', color: BLACK, face: 2, acc: 'none' },
  { label: 'Kacamata hitam', gender: 'M', skin: SKIN[2], hair: 'short', color: BROWN, face: 4, acc: 'shades' },
  { label: 'Jabrik cokelat', gender: 'M', skin: SKIN[0], hair: 'spiky', color: '#b5562b', face: 1, acc: 'none' },
  { label: 'Rambut uban berkacamata', gender: 'M', skin: SKIN[1], hair: 'short', color: '#a3a8ad', face: 0, acc: 'glasses' },
  { label: 'Topi tim ceria', gender: 'M', skin: SKIN[0], hair: 'cap', color: BLACK, face: 3, acc: 'none' },
  { label: 'Berkacamata', gender: 'M', skin: SKIN[4], hair: 'short', color: BLACK, face: 3, acc: 'glasses' },
  { label: 'Mohawk', gender: 'M', skin: SKIN[1], hair: 'mohawk', color: BLACK, face: 3, acc: 'none' },
  { label: 'Botak berkacamata', gender: 'M', skin: SKIN[3], hair: 'bald', color: BLACK, face: 0, acc: 'glasses' },
  { label: 'Keriting cokelat', gender: 'M', skin: SKIN[1], hair: 'curly', color: BROWN, face: 0, acc: 'none' },
  { label: 'Cepak kacamata hitam', gender: 'M', skin: SKIN[1], hair: 'buzz', color: BLACK, face: 4, acc: 'shades' },
  { label: 'Jabrik serius', gender: 'M', skin: SKIN[4], hair: 'spiky', color: BLACK, face: 2, acc: 'none' },
  { label: 'Topi tim kacamata hitam', gender: 'M', skin: SKIN[2], hair: 'cap', color: BLACK, face: 4, acc: 'shades' },
  // ---------- putri ----------
  { label: 'Rambut bob', gender: 'F', skin: SKIN[1], hair: 'bob', color: BROWN, face: 0, acc: 'none' },
  { label: 'Hijab ungu', gender: 'F', skin: SKIN[2], hair: 'hijab', color: '#6d5bb0', face: 3, acc: 'none' },
  { label: 'Kuncir kuda', gender: 'F', skin: SKIN[2], hair: 'pony', color: BLACK, face: 1, acc: 'none' },
  { label: 'Rambut panjang berkacamata', gender: 'F', skin: SKIN[1], hair: 'long', color: BLACK, face: 0, acc: 'glasses' },
  { label: 'Rambut cepol', gender: 'F', skin: SKIN[1], hair: 'bun', color: BROWN, face: 0, acc: 'none' },
  { label: 'Hijab merah muda', gender: 'F', skin: SKIN[0], hair: 'hijab', color: '#e0789a', face: 0, acc: 'none' },
  { label: 'Rambut panjang', gender: 'F', skin: SKIN[4], hair: 'long', color: DARK, face: 3, acc: 'none' },
  { label: 'Topi tim berkuncir', gender: 'F', skin: SKIN[3], hair: 'capPony', color: BLACK, face: 3, acc: 'none' },
  { label: 'Kuncir dua', gender: 'F', skin: SKIN[0], hair: 'twin', color: '#8a4b2a', face: 1, acc: 'none' },
  { label: 'Hijab hitam', gender: 'F', skin: SKIN[3], hair: 'hijab', color: '#2f3540', face: 2, acc: 'none' },
  { label: 'Bob hitam', gender: 'F', skin: SKIN[4], hair: 'bob', color: BLACK, face: 3, acc: 'none' },
  { label: 'Kuncir berkacamata', gender: 'F', skin: SKIN[0], hair: 'pony', color: BROWN, face: 0, acc: 'glasses' },
  { label: 'Hijab biru', gender: 'F', skin: SKIN[1], hair: 'hijab', color: '#3a6fc4', face: 1, acc: 'none' },
  { label: 'Cepol dua', gender: 'F', skin: SKIN[2], hair: 'odango', color: DARK, face: 3, acc: 'none' },
  { label: 'Panjang kacamata hitam', gender: 'F', skin: SKIN[2], hair: 'long', color: BROWN, face: 4, acc: 'shades' },
  { label: 'Cepol hitam', gender: 'F', skin: SKIN[4], hair: 'bun', color: BLACK, face: 2, acc: 'none' },
];

export const AVATAR_COUNT = AVATARS.length;

export const isAvatar = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < AVATAR_COUNT;

/** Indeks avatar yang boleh dipakai gender ini. */
export const avatarsFor = (gender: AvatarGender | undefined): number[] => AVATARS.map((a, i) => (a.gender === (gender === 'F' ? 'F' : 'M') ? i : -1)).filter((i) => i >= 0);

/** Avatar cocok dengan gender pemain (gender kosong dianggap putra, sama seperti data pemain). */
export const avatarFits = (v: unknown, gender: AvatarGender | undefined): v is number => isAvatar(v) && AVATARS[v].gender === (gender === 'F' ? 'F' : 'M');

/**
 * Avatar pemain: pilihan sendiri bila cocok dengan gendernya, selain itu avatar bawaan yang stabil dari id/nama
 * dan selalu dari set gender yang sama.
 */
export function avatarOf(p: { id?: string; name?: string; gender?: AvatarGender; avatar?: number | null }): number {
  if (avatarFits(p.avatar, p.gender)) return p.avatar;
  const key = p.id || p.name || '';
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  const pool = avatarsFor(p.gender);
  return pool[h % pool.length];
}

/** Hanya foto dari CDN Reclub yang disimpan (tidak menyimpan URL sembarang). */
export function safePhoto(url: unknown): string | undefined {
  if (typeof url !== 'string' || url.length > 300) return undefined;
  return /^https:\/\/(assets|media)\.reclub\.co\/[\w./%-]+(\?[\w=&.%-]*)?$/.test(url) ? url : undefined;
}

