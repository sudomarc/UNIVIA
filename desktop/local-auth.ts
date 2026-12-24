import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { LocalEventStore } from "./local-store.ts";

/** Rôles du personnel de l'école (prototype intégré, sans ses PIN de démo). */
export const LOCAL_ROLES = [
  "direction",
  "scolarite",
  "comptabilite",
  "enseignant",
  "agent",
  "admissions",
] as const;
export type LocalRole = (typeof LOCAL_ROLES)[number];

export type LocalActor = {
  userId: string;
  username: string;
  role: LocalRole;
  schoolId: string;
};

const SESSION_HOURS = 12;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  return { salt, hash: scryptSync(password, salt, 64).toString("hex") };
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isLocalRole(value: unknown): value is LocalRole {
  return typeof value === "string" && (LOCAL_ROLES as readonly string[]).includes(value);
}

/**
 * Comptes locaux liés à l'école de l'installation. Mot de passe scrypt+sel,
 * sessions opaques hachées en base, verrouillage après échecs répétés.
 * Aucun compte ni PIN par défaut : le premier compte direction est créé
 * explicitement à l'installation (variables d'environnement du service).
 */
export class LocalAuth {
  private readonly store: LocalEventStore;
  constructor(store: LocalEventStore) {
    this.store = store;
    this.store.withDatabase((database) => {
      database.exec(`
        CREATE TABLE IF NOT EXISTS local_users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL UNIQUE,
          role TEXT NOT NULL,
          school_id TEXT NOT NULL,
          password_salt TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          disabled INTEGER NOT NULL DEFAULT 0,
          failed_attempts INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS local_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES local_users(id),
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
      `);
    });
  }

  userCount(): number {
    return this.store.withDatabase((database) => {
      const row = database.prepare("SELECT COUNT(*) AS c FROM local_users").get() as { c: number };
      return Number(row.c);
    });
  }

  createUser(input: { username: string; password: string; role: LocalRole }): LocalActor {
    const username = input.username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,64}$/.test(username)) throw new Error("username_invalid");
    if (typeof input.password !== "string" || input.password.length < 10 || input.password.length > 200) {
      throw new Error("password_too_short");
    }
    if (!isLocalRole(input.role)) throw new Error("role_invalid");
    const { salt, hash } = hashPassword(input.password);
    const id = crypto.randomUUID();
    try {
      this.store.withDatabase((database) => {
        database
          .prepare(
            `INSERT INTO local_users (id, username, role, school_id, password_salt, password_hash, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(id, username, input.role, this.store.schoolId, salt, hash, new Date().toISOString());
      });
    } catch (cause) {
      if (String(cause).includes("UNIQUE")) throw new Error("username_taken");
      throw cause;
    }
    return { userId: id, username, role: input.role, schoolId: this.store.schoolId };
  }

  /** Crée le compte direction initial seulement si aucun compte n'existe. */
  bootstrapDirection(username: string, password: string): LocalActor | null {
    if (this.userCount() > 0) return null;
    return this.createUser({ username, password, role: "direction" });
  }

  login(
    username: string,
    password: string,
    now = new Date()
  ): { token: string; actor: LocalActor; expiresAt: string } {
    const normalized = String(username ?? "").trim().toLowerCase();
    // Le comptage des échecs doit être commité même quand le login est rejeté :
    // on retourne un sentinel depuis la transaction, on lève après le COMMIT.
    const outcome = this.store.transaction((database) => {
      const user = database
        .prepare("SELECT * FROM local_users WHERE username = ?")
        .get(normalized) as
        | {
            id: string;
            username: string;
            role: string;
            school_id: string;
            password_salt: string;
            password_hash: string;
            disabled: number;
            failed_attempts: number;
            locked_until: string | null;
          }
        | undefined;
      // Réponse identique compte inconnu / mauvais mot de passe / autre école.
      if (!user || user.disabled || user.school_id !== this.store.schoolId) {
        return { error: "invalid_credentials" } as const;
      }
      if (user.locked_until && Date.parse(user.locked_until) > now.getTime()) {
        return { error: "account_locked" } as const;
      }
      const candidate = scryptSync(String(password ?? ""), user.password_salt, 64);
      const expected = Buffer.from(user.password_hash, "hex");
      if (candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) {
        const failed = Number(user.failed_attempts) + 1;
        const lockedUntil =
          failed >= MAX_FAILED_LOGINS
            ? new Date(now.getTime() + LOCK_MINUTES * 60 * 1000).toISOString()
            : null;
        database
          .prepare("UPDATE local_users SET failed_attempts = ?, locked_until = ? WHERE id = ?")
          .run(lockedUntil ? 0 : failed, lockedUntil, user.id);
        return { error: lockedUntil ? "account_locked" : "invalid_credentials" } as const;
      }
      database
        .prepare("UPDATE local_users SET failed_attempts = 0, locked_until = NULL WHERE id = ?")
        .run(user.id);
      const token = randomBytes(32).toString("base64url");
      const expiresAt = new Date(now.getTime() + SESSION_HOURS * 60 * 60 * 1000).toISOString();
      database
        .prepare(
          "INSERT INTO local_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
        )
        .run(tokenHash(token), user.id, now.toISOString(), expiresAt);
      return {
        token,
        expiresAt,
        actor: {
          userId: user.id,
          username: user.username,
          role: user.role as LocalRole,
          schoolId: user.school_id,
        },
      } as const;
    });
    if ("error" in outcome) throw new Error(outcome.error);
    return outcome;
  }

  actorForToken(token: string | null | undefined, now = new Date()): LocalActor | null {
    if (!token) return null;
    return this.store.withDatabase((database) => {
      const row = database
        .prepare(
          `SELECT u.id, u.username, u.role, u.school_id, s.expires_at
           FROM local_sessions s JOIN local_users u ON u.id = s.user_id
           WHERE s.token_hash = ? AND u.disabled = 0`
        )
        .get(tokenHash(token)) as
        | { id: string; username: string; role: string; school_id: string; expires_at: string }
        | undefined;
      if (!row || Date.parse(row.expires_at) <= now.getTime()) return null;
      if (row.school_id !== this.store.schoolId || !isLocalRole(row.role)) return null;
      return { userId: row.id, username: row.username, role: row.role, schoolId: row.school_id };
    });
  }

  logout(token: string | null | undefined) {
    if (!token) return;
    this.store.withDatabase((database) => {
      database.prepare("DELETE FROM local_sessions WHERE token_hash = ?").run(tokenHash(token));
    });
  }

  changePassword(actor: LocalActor, currentPassword: string, newPassword: string) {
    if (newPassword.length < 10 || newPassword.length > 200) throw new Error("password_too_short");
    // Revérifie le mot de passe actuel via un login complet (verrouillage inclus).
    this.login(actor.username, currentPassword);
    const { salt, hash } = hashPassword(newPassword);
    this.store.transaction((database) => {
      database
        .prepare("UPDATE local_users SET password_salt = ?, password_hash = ? WHERE id = ?")
        .run(salt, hash, actor.userId);
      database.prepare("DELETE FROM local_sessions WHERE user_id = ?").run(actor.userId);
    });
  }
}
