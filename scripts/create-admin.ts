import 'dotenv/config';
import { closeDatabase, db, initializeSchema, withTransaction } from '../server/db.ts';
import { hashPassword } from '../server/auth.ts';

async function createInitialAdmin(): Promise<void> {
  const fullName = process.env.INITIAL_ADMIN_NAME?.trim();
  const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD;

  if (!fullName || fullName.length > 120) {
    throw new Error('Set INITIAL_ADMIN_NAME to a name between 1 and 120 characters.');
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Set INITIAL_ADMIN_EMAIL to a valid email address.');
  }
  if (!password || password.length < 12 || password.length > 128) {
    throw new Error('Set INITIAL_ADMIN_PASSWORD to a password between 12 and 128 characters.');
  }

  initializeSchema();
  await withTransaction(async () => {
    const existingAdmin = await db.prepare("SELECT id FROM profiles WHERE role = 'admin' LIMIT 1").get();
    if (existingAdmin) {
      throw new Error('An Admin account already exists; refusing to create another bootstrap Admin.');
    }

    await db.prepare(
      `INSERT INTO profiles (email, full_name, role, password_hash)
       VALUES (?, ?, 'admin', ?)`
    ).run(email, fullName, hashPassword(password));
  });

  console.log(`Initial Admin created for ${email}. Remove the temporary bootstrap password from your environment.`);
}

try {
  await createInitialAdmin();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
