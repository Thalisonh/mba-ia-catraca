import type { Db } from './db.js';
import { upsertSeedUser, type Role } from './auth/users.js';

export const SEED_USERS: ReadonlyArray<{ name: string; email: string; password: string; role: Role }> = [
  { name: 'Organizadora A', email: 'org.a@catraca.dev', password: 'catraca123', role: 'organizer' },
  { name: 'Organizador B', email: 'org.b@catraca.dev', password: 'catraca123', role: 'organizer' },
  { name: 'Participante Seed', email: 'participante@catraca.dev', password: 'catraca123', role: 'participant' },
];

export async function seed(db: Db): Promise<void> {
  for (const user of SEED_USERS) await upsertSeedUser(db, user);
}
