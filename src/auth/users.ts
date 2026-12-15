import type { Db } from '../db.js';
import { hashPassword, verifyPassword } from './passwords.js';

export type Role = 'organizer' | 'participant';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class SignupError extends Error {
  constructor(readonly field: 'name' | 'email' | 'password', message: string) {
    super(message);
  }
}

export async function findUserById(db: Db, id: string): Promise<User | null> {
  const { rows } = await db.query<User>('SELECT id, name, email, role FROM users WHERE id = $1', [id]);
  return rows[0] ?? null;
}

export async function createParticipant(db: Db, input: { name: string; email: string; password: string }): Promise<User> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name) throw new SignupError('name', 'Informe o nome.');
  if (!EMAIL_RE.test(email)) throw new SignupError('email', 'E-mail inválido.');
  if (input.password.length < 6) throw new SignupError('password', 'A senha precisa ter pelo menos 6 caracteres.');
  const hash = await hashPassword(input.password);
  try {
    const { rows } = await db.query<User>(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'participant')
       RETURNING id, name, email, role`,
      [name, email, hash],
    );
    return rows[0]!;
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw new SignupError('email', 'Este e-mail já está cadastrado.');
    throw err;
  }
}

export async function authenticate(db: Db, email: string, password: string): Promise<User | null> {
  const { rows } = await db.query<User & { password_hash: string }>(
    'SELECT id, name, email, role, password_hash FROM users WHERE lower(email) = lower($1)',
    [email.trim()],
  );
  const row = rows[0];
  if (!row || !(await verifyPassword(password, row.password_hash))) return null;
  return { id: row.id, name: row.name, email: row.email, role: row.role };
}

/** Cria ou atualiza uma conta pela seed; idempotente por e-mail. */
export async function upsertSeedUser(
  db: Db,
  input: { name: string; email: string; password: string; role: Role },
): Promise<void> {
  const hash = await hashPassword(input.password);
  await db.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, lower($2), $3, $4)
     ON CONFLICT ((lower(email))) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, password_hash = EXCLUDED.password_hash`,
    [input.name, input.email, hash, input.role],
  );
}
