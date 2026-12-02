import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Session } from '../shared/types.ts';
import { lastActivity } from '../shared/schedule.ts';

const file = resolve(process.env.DB_FILE ?? 'data/match.db');
mkdirSync(dirname(file), { recursive: true });
const db = new DatabaseSync(file);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS hosts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    token TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_host ON sessions(host_id);
  CREATE TABLE IF NOT EXISTS player_tokens (
    token TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    player_id TEXT NOT NULL
  );
  -- Akun umum (tanpa booking Wins Court): login no. HP / email + PIN 6 digit.
  -- Terhubung ke baris hosts lewat host_id (no. HP sama = identitas host yang sama).
  CREATE TABLE IF NOT EXISTS accounts (
    host_id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    pin_hash TEXT NOT NULL,
    pin_salt TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  -- PIN login cepat penyewa Wins Court: masuk lagi dengan no. HP + PIN 6 digit, tanpa mengetik nama.
  -- Jadwal tetap diambil dari Wins Court memakai nama & no. HP yang tersimpan di hosts.
  CREATE TABLE IF NOT EXISTS renter_pins (
    host_id TEXT PRIMARY KEY,
    pin_hash TEXT NOT NULL,
    pin_salt TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

export interface Host {
  id: string;
  name: string;
  phone: string;
  token: string;
}

export const hosts = {
  byToken(token: string): Host | undefined {
    return db.prepare('SELECT id, name, phone, token FROM hosts WHERE token = ?').get(token) as Host | undefined;
  },
  byPhone(phone: string): Host | undefined {
    return db.prepare('SELECT id, name, phone, token FROM hosts WHERE phone = ?').get(phone) as Host | undefined;
  },
  upsert(h: Host) {
    db.prepare(
      `INSERT INTO hosts (id, name, phone, token, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(phone) DO UPDATE SET name = excluded.name, token = excluded.token`,
    ).run(h.id, h.name, h.phone, h.token, Date.now());
    return hosts.byPhone(h.phone)!;
  },
};

export interface Account {
  host_id: string;
  email: string;
  pin_hash: string;
  pin_salt: string;
}

export const accounts = {
  byHost(hostId: string): Account | undefined {
    return db.prepare('SELECT host_id, email, pin_hash, pin_salt FROM accounts WHERE host_id = ?').get(hostId) as Account | undefined;
  },
  byEmail(email: string): Account | undefined {
    return db.prepare('SELECT host_id, email, pin_hash, pin_salt FROM accounts WHERE email = ?').get(email) as Account | undefined;
  },
  create(a: Account) {
    db.prepare('INSERT INTO accounts (host_id, email, pin_hash, pin_salt, created_at) VALUES (?, ?, ?, ?, ?)').run(
      a.host_id,
      a.email,
      a.pin_hash,
      a.pin_salt,
      Date.now(),
    );
  },
};

export interface RenterPin {
  host_id: string;
  pin_hash: string;
  pin_salt: string;
}

export const renterPins = {
  byHost(hostId: string): RenterPin | undefined {
    return db.prepare('SELECT host_id, pin_hash, pin_salt FROM renter_pins WHERE host_id = ?').get(hostId) as RenterPin | undefined;
  },
  set(hostId: string, pinHash: string, salt: string) {
    db.prepare(
      `INSERT INTO renter_pins (host_id, pin_hash, pin_salt, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(host_id) DO UPDATE SET pin_hash = excluded.pin_hash, pin_salt = excluded.pin_salt, updated_at = excluded.updated_at`,
    ).run(hostId, pinHash, salt, Date.now());
  },
  remove(hostId: string) {
    db.prepare('DELETE FROM renter_pins WHERE host_id = ?').run(hostId);
  },
};

/* ---------- dashboard admin ---------- */

export interface AdminUser {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  type: 'akun_umum' | 'penyewa_wins';
  created_at: number;
  account_created_at: number | null;
  sessions: number;
  last_activity: number | null;
  /** Penyewa Wins Court sudah membuat PIN login cepat. */
  has_pin: number;
}

export interface AdminSessionRow {
  id: string;
  slug: string;
  host_id: string;
  booking_id: string;
  data: string;
  updated_at: number;
}

export const admin = {
  users(): AdminUser[] {
    return db
      .prepare(
        `SELECT h.id, h.name, h.phone, a.email, h.created_at, a.created_at AS account_created_at,
                CASE WHEN a.host_id IS NULL THEN 'penyewa_wins' ELSE 'akun_umum' END AS type,
                (SELECT COUNT(*) FROM sessions s WHERE s.host_id = h.id) AS sessions,
                (SELECT MAX(updated_at) FROM sessions s WHERE s.host_id = h.id) AS last_activity,
                (SELECT COUNT(*) FROM renter_pins r WHERE r.host_id = h.id) AS has_pin
         FROM hosts h LEFT JOIN accounts a ON a.host_id = h.id
         ORDER BY h.created_at DESC`,
      )
      .all() as unknown as AdminUser[];
  },
  sessions(): AdminSessionRow[] {
    return db.prepare('SELECT id, slug, host_id, booking_id, data, updated_at FROM sessions ORDER BY updated_at DESC').all() as unknown as AdminSessionRow[];
  },
  setPin(hostId: string, pinHash: string, salt: string): boolean {
    return db.prepare('UPDATE accounts SET pin_hash = ?, pin_salt = ? WHERE host_id = ?').run(pinHash, salt, hostId).changes > 0;
  },
  /**
   * Hapus pengguna beserta seluruh datanya: akun umum (email & PIN), semua sesi yang ia buat
   * (pemain, ronde, skor) dan token pemain sesi tersebut. Satu transaksi: semua atau tidak sama sekali.
   */
  deleteUser(hostId: string): { slugs: string[] } {
    const rows = db.prepare('SELECT id, slug FROM sessions WHERE host_id = ?').all(hostId) as { id: string; slug: string }[];
    db.exec('BEGIN');
    try {
      for (const r of rows) db.prepare('DELETE FROM player_tokens WHERE session_id = ?').run(r.id);
      db.prepare('DELETE FROM sessions WHERE host_id = ?').run(hostId);
      db.prepare('DELETE FROM accounts WHERE host_id = ?').run(hostId);
      db.prepare('DELETE FROM renter_pins WHERE host_id = ?').run(hostId);
      db.prepare('DELETE FROM hosts WHERE id = ?').run(hostId);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return { slugs: rows.map((r) => r.slug) };
  },
  /** Salinan database yang konsisten (aman saat aplikasi berjalan). */
  backupTo(path: string) {
    db.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
  },
};

export const hostById = (id: string): Host | undefined =>
  db.prepare('SELECT id, name, phone, token FROM hosts WHERE id = ?').get(id) as Host | undefined;

export const sessions = {
  get(slug: string): Session | undefined {
    const row = db.prepare('SELECT data FROM sessions WHERE slug = ?').get(slug) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as Session) : undefined;
  },
  byHost(hostId: string): Session[] {
    const rows = db.prepare('SELECT data FROM sessions WHERE host_id = ? ORDER BY updated_at DESC').all(hostId) as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as Session);
  },
  save(s: Session) {
    db.prepare(
      `INSERT INTO sessions (id, slug, host_id, booking_id, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    ).run(s.id, s.slug, s.hostId, s.bookingId, JSON.stringify(s), Date.now());
  },
  remove(id: string) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    db.prepare('DELETE FROM player_tokens WHERE session_id = ?').run(id);
  },
  /**
   * Masa simpan data pertandingan akun umum: sesi manual (booking_id MANUAL-…) dihapus
   * beserta pemain, ronde, skor & token pemainnya setelah `days` hari sejak terakhir dipakai
   * (jam main selesai, jadwal diubah, atau match terakhir).
   * Data akun (nama, email, no. HP, PIN) di tabel hosts/accounts TIDAK ikut dihapus.
   */
  purgeManual(days: number): { slugs: string[] } {
    const cutoff = Date.now() - days * 86_400_000;
    const rows = db.prepare("SELECT id, slug, data FROM sessions WHERE booking_id LIKE 'MANUAL-%'").all() as { id: string; slug: string; data: string }[];
    const slugs: string[] = [];
    for (const r of rows) {
      let end = NaN;
      try {
        end = lastActivity(JSON.parse(r.data) as Session);
      } catch {
        /* data rusak: biarkan */
      }
      if (Number.isFinite(end) && end < cutoff) {
        sessions.remove(r.id);
        slugs.push(r.slug);
      }
    }
    return { slugs };
  },
};

export const playerTokens = {
  create(token: string, sessionId: string, playerId: string) {
    db.prepare('INSERT INTO player_tokens (token, session_id, player_id) VALUES (?, ?, ?)').run(token, sessionId, playerId);
  },
  resolve(token: string, sessionId: string): string | undefined {
    const row = db.prepare('SELECT player_id FROM player_tokens WHERE token = ? AND session_id = ?').get(token, sessionId) as
      | { player_id: string }
      | undefined;
    return row?.player_id;
  },
};
