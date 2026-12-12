import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { AVATARS, avatarsFor, type AvatarGender, type AvatarPreset } from '../../shared/avatars.ts';

export const INK = '#2f2622';
const BASE_SKIN = '#fff3df';

/**
 * Kepala chibi (titik 0,0 = tengah kepala, ±11 unit). Tanpa preset = tampilan lama (tanpa rambut, wajah dari `face`).
 * band = warna tim (ikat kepala / topi); facing = arah hadap (1 kanan, -1 kiri).
 */
export function ChibiHead({ preset, band, facing = 1, ring = false, face = 0 }: { preset?: AvatarPreset | null; band: string; facing?: 1 | -1; ring?: boolean; face?: number }) {
  const a = preset ?? null;
  const skin = a?.skin ?? BASE_SKIN;
  const hair = a?.hair;
  const col = a?.color ?? INK;
  const f = a ? a.face : face % 4;
  const cap = hair === 'cap' || hair === 'capPony';
  const hairCap = hair && hair !== 'hijab' && hair !== 'bald' && !cap;
  return (
    <g>
      {/* lapisan belakang: rambut panjang, kuncir, cepol, hijab */}
      {(hair === 'long' || hair === 'bob') && (
        <g fill={col}>
          <path d={hair === 'long' ? 'M-10.2 -3 Q-12.8 6 -9.8 11 L-6.2 11 Q-8.6 4 -7.2 -2 Z' : 'M-10.2 -3 Q-12 3 -10 6.4 L-6.6 6.4 Q-8.4 2 -7.2 -2 Z'} />
          <path d={hair === 'long' ? 'M10.2 -3 Q12.8 6 9.8 11 L6.2 11 Q8.6 4 7.2 -2 Z' : 'M10.2 -3 Q12 3 10 6.4 L6.6 6.4 Q8.4 2 7.2 -2 Z'} />
        </g>
      )}
      {hair === 'twin' && (
        <g fill={col} stroke={INK} strokeWidth="0.5">
          <path d="M-8.6 -4 Q-15.6 -3 -15 6.6 Q-12.6 3 -11.2 5.6 Q-11.6 0 -8 -0.6 Z" />
          <path d="M8.6 -4 Q15.6 -3 15 6.6 Q12.6 3 11.2 5.6 Q11.6 0 8 -0.6 Z" />
        </g>
      )}
      {(hair === 'pony' || hair === 'capPony') && (
        <g transform={`scale(${-facing} 1)`}>
          <path d="M7 -6 Q16 -7 16.5 2 Q14.5 -1 12.5 3.4 Q12 -2 6.5 -2 Z" fill={col} stroke={INK} strokeWidth="0.5" />
        </g>
      )}
      {hair === 'odango' && (
        <g fill={col} stroke={INK} strokeWidth="0.6">
          <circle cx="-7.4" cy="-9" r="3.3" />
          <circle cx="7.4" cy="-9" r="3.3" />
        </g>
      )}
      {hair === 'bun' && <circle cx="0" cy="-10.6" r="3.6" fill={col} stroke={INK} strokeWidth="0.6" />}
      {hair === 'hijab' && <path d="M-12.4 1 Q-12.6 -11.6 0 -11.8 Q12.6 -11.6 12.4 1 Q12.6 9 9 13 L-9 13 Q-12.6 9 -12.4 1 Z" fill={col} stroke={INK} strokeWidth="0.7" />}

      {/* kepala */}
      <ellipse cx="0" cy="0" rx="10.2" ry="9.2" fill={skin} stroke={ring ? 'var(--text)' : INK} strokeWidth={ring ? 1.6 : 1} />

      {/* rambut depan */}
      {hairCap && (
        <path
          d="M-10.1 -1.6 Q-10.7 -9.7 0 -10 Q10.7 -9.7 10.1 -1.6 Q6 -4.8 0 -4.5 Q-6 -4.8 -10.1 -1.6 Z"
          fill={col}
          fillOpacity={hair === 'buzz' || hair === 'mohawk' ? 0.55 : 1}
          stroke={INK}
          strokeWidth="0.6"
        />
      )}
      {hair === 'spiky' && <path d="M-7.4 -7 L-6 -12.6 L-3.4 -8.8 L-1 -13.4 L1.4 -9 L3.8 -13 L5.6 -8.6 L8.4 -11.2 L8.6 -6 Z" fill={col} stroke={INK} strokeWidth="0.6" strokeLinejoin="round" />}
      {hair === 'mohawk' && <path d="M-2.6 -6 Q-3 -12.6 0 -15 Q3 -12.6 2.6 -6 Z" fill={col} stroke={INK} strokeWidth="0.6" strokeLinejoin="round" />}
      {hair === 'bald' && <ellipse cx="-3.4" cy="-7" rx="2.6" ry="1.2" fill="#fff" opacity="0.55" transform="rotate(-20 -3.4 -7)" />}
      {hair === 'curly' && (
        <g fill={col} stroke={INK} strokeWidth="0.5">
          {[-7.2, -3.6, 0, 3.6, 7.2].map((x, i) => (
            <circle key={x} cx={x} cy={i % 2 ? -10.4 : -9.4} r="2.8" />
          ))}
        </g>
      )}
      {hair === 'hijab' && (
        <>
          <path d="M-10.9 2 Q-11.8 -10.8 0 -11 Q11.8 -10.8 10.9 2 Q9 -4.6 0 -5 Q-9 -4.6 -10.9 2 Z" fill={col} />
          <path d="M-9.6 4.6 Q0 13.4 9.6 4.6 Q10 9.6 0 12 Q-10 9.6 -9.6 4.6 Z" fill={col} />
        </>
      )}

      {/* ikat kepala warna tim (atau topi tim) */}
      {cap ? (
        <>
          <path d="M-10 -2.4 Q-10.6 -11.2 0 -11.4 Q10.6 -11.2 10 -2.4 Q0 -4.6 -10 -2.4 Z" fill={band} stroke={INK} strokeWidth="0.7" />
          <g transform={`scale(${facing} 1)`}>
            <path d="M3 -3.4 Q10.4 -5 15.4 -2.4 Q10.6 -0.8 3 -1.8 Z" fill={band} stroke={INK} strokeWidth="0.7" strokeLinejoin="round" />
          </g>
          <circle cx="0" cy="-11" r="1" fill={INK} />
        </>
      ) : (
        <>
          <path d="M-9.6 -3.2 Q0 -7.4 9.6 -3.2 L9.2 -0.6 Q0 -4.8 -9.2 -0.6 Z" fill={band} stroke={INK} strokeWidth="0.7" />
          <g transform={`scale(${-facing} 1)`}>
            <path d="M9 -2.6 l4.2 -2.6 l-0.6 3.4 Z" fill={band} stroke={INK} strokeWidth="0.6" strokeLinejoin="round" />
            <path d="M9 -1.8 l4 1.6 l-2.6 2 Z" fill={band} stroke={INK} strokeWidth="0.6" strokeLinejoin="round" />
          </g>
        </>
      )}

      {/* pipi */}
      <ellipse cx="-5.6" cy="3.4" rx="1.9" ry="1.1" fill="#ff9aa2" opacity="0.65" />
      <ellipse cx="5.6" cy="3.4" rx="1.9" ry="1.1" fill="#ff9aa2" opacity="0.65" />

      {/* wajah */}
      <g transform={`translate(${facing * 0.8} 0)`} stroke={INK} strokeWidth="0.95" strokeLinecap="round" fill="none">
        {f === 0 && (
          <>
            <path d="M-4.4 1.2 q1.2 -1.6 2.4 0" />
            <path d="M2 1.2 q1.2 -1.6 2.4 0" />
            <path d="M-1.4 3.6 q1.4 1.4 2.8 0" />
          </>
        )}
        {f === 1 && (
          <>
            <circle cx="-3.1" cy="0.9" r="0.95" fill={INK} stroke="none" />
            <path d="M2.1 1 h2.2" />
            <path d="M-1.2 3.5 q1.2 1.1 2.4 0" />
          </>
        )}
        {f === 2 && (
          <>
            <path d="M-4.6 -0.6 l2.2 0.7 M4.6 -0.6 l-2.2 0.7" />
            <circle cx="-3.2" cy="1.4" r="0.9" fill={INK} stroke="none" />
            <circle cx="3.2" cy="1.4" r="0.9" fill={INK} stroke="none" />
            <path d="M-1 4 h2" />
          </>
        )}
        {f === 3 && (
          <>
            <circle cx="-3.2" cy="1" r="1.05" fill={INK} stroke="none" />
            <circle cx="3.2" cy="1" r="1.05" fill={INK} stroke="none" />
            <circle cx="-2.85" cy="0.65" r="0.35" fill="#fff" stroke="none" />
            <circle cx="3.55" cy="0.65" r="0.35" fill="#fff" stroke="none" />
            <path d="M-1.5 3.4 q1.5 2 3 0 Z" fill="#e85d6a" strokeWidth="0.8" />
          </>
        )}
        {f === 4 && (
          <>
            <path d="M-4.4 1 h2.4 M2 1 h2.4" />
            <path d="M-1.4 3.8 q1.6 0.9 3 -0.4" />
          </>
        )}
        {a?.acc === 'glasses' && (
          <g strokeWidth="0.7">
            <circle cx="-3.2" cy="1.1" r="2.3" />
            <circle cx="3.2" cy="1.1" r="2.3" />
            <path d="M-0.9 1 h1.8" />
          </g>
        )}
        {a?.acc === 'shades' && (
          <g fill={INK} strokeWidth="0.6">
            <rect x="-5.6" y="-0.4" width="4.6" height="3" rx="1.3" />
            <rect x="1" y="-0.4" width="4.6" height="3" rx="1.3" />
            <path d="M-1 0.6 h2" />
          </g>
        )}
      </g>
    </g>
  );
}

/** Avatar kecil (kotak) untuk daftar pemain & form. band default ikut gender seperti avatar lama. */
export function ChibiAvatar({ index, size = 36, band = 'var(--lime)', className = '', title }: { index: number; size?: number; band?: string; className?: string; title?: string }) {
  return (
    <svg className={`chibi-avatar ${className}`} width={size} height={size} viewBox="-14 -14.5 28 28" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <ChibiHead preset={AVATARS[index] ?? AVATARS[0]} band={band} facing={1} />
    </svg>
  );
}

/** Wajah pemain tanpa kotak: foto (Reclub) bila ada, selain itu chibi. Ukuran mengikuti kelas .chibi-avatar. */
export function PlayerFace({ index, photo, size = 36, band, title }: { index: number; photo?: string; size?: number; band?: string; title?: string }) {
  const [broken, setBroken] = useState(false);
  if (photo && !broken)
    return <img className="chibi-avatar photo-face" src={photo} width={size} height={size} alt={title ?? ''} crossOrigin="anonymous" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  return <ChibiAvatar index={index} size={size} band={band} title={title} />;
}

/** Kisi pilihan avatar chibi, hanya dari set gender pemain. */
export function AvatarPicker({ value, onChange, gender, disabled = false }: { value: number; onChange: (v: number) => void; gender: AvatarGender | undefined; disabled?: boolean }) {
  const band = gender === 'F' ? 'var(--mint)' : 'var(--lime)';
  return (
    <div className="avatar-picker" role="radiogroup" aria-label="Pilih avatar">
      {avatarsFor(gender).map((i) => (
        <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={AVATARS[i].label} title={AVATARS[i].label} className={value === i ? 'on' : ''} disabled={disabled} onClick={() => onChange(i)}>
          <ChibiAvatar index={i} size={52} band={band} />
        </button>
      ))}
    </div>
  );
}

/** Gambar avatar chibi sebagai <img> (untuk kanvas, mis. gambar juara yang dibagikan). band harus warna nyata, bukan var(). */
export async function chibiImage(index: number, band: string, px = 256): Promise<HTMLImageElement> {
  const div = document.createElement('div');
  const root = createRoot(div);
  flushSync(() =>
    root.render(
      <svg xmlns="http://www.w3.org/2000/svg" width={px} height={px} viewBox="-14 -14.5 28 28">
        <ChibiHead preset={AVATARS[index] ?? AVATARS[0]} band={band} />
      </svg>,
    ),
  );
  const svg = div.innerHTML;
  root.unmount();
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  return img;
}

/**
 * Gambar wajah pemain untuk kanvas (gambar juara / peringkat yang dibagikan): foto Reclub dipotong persegi
 * dengan sudut membulat, atau avatar chibi bila tidak ada foto / foto gagal dimuat.
 */
export async function playerImage(p: { photo?: string; gender?: 'M' | 'F'; index: number }, px = 256): Promise<CanvasImageSource> {
  const band = p.gender === 'F' ? '#2BC58A' : '#C6FF3D';
  if (p.photo) {
    // Coba URL asli; bila gagal (mis. tersimpan di cache tanpa CORS), coba sekali lagi dengan URL berbeda.
    for (const src of [p.photo, `${p.photo}${p.photo.includes('?') ? '&' : '?'}cors=1`]) {
      try {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'no-referrer';
        img.src = src;
        await Promise.race([img.decode(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000))]);
        const c = document.createElement('canvas');
        c.width = c.height = px;
        const g = c.getContext('2d')!;
        const r = px * 0.3;
        g.beginPath();
        g.moveTo(r, 0);
        g.arcTo(px, 0, px, px, r);
        g.arcTo(px, px, 0, px, r);
        g.arcTo(0, px, 0, 0, r);
        g.arcTo(0, 0, px, 0, r);
        g.closePath();
        g.clip();
        const s = Math.min(img.naturalWidth, img.naturalHeight);
        g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, px, px);
        g.getImageData(0, 0, 1, 1); // pastikan kanvas tidak "tercemar" (CORS); gagal → coba lagi / chibi
        return c;
      } catch {
        /* coba berikutnya */
      }
    }
  }
  return chibiImage(p.index, band, px);
}
