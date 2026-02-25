/**
 * Seed one Super Admin for platform login.
 * Run: npx tsx src/db/seedSuperAdmin.ts
 *
 * Default credentials:
 *   Email: superadmin@hirematrix.dev
 *   Password: SuperAdmin123!
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const DEFAULT_EMAIL = 'superadmin@hirematrix.dev';
const DEFAULT_PASSWORD = 'SuperAdmin123!';

async function seed() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
    const hash = await bcrypt.hash(DEFAULT_PASSWORD, 10);
    await client.query(
      `INSERT INTO super_admins (email, password_hash, full_name)
       VALUES ($1, $2, $3)
       ON CONFLICT (email) DO UPDATE SET password_hash = $2, full_name = $3, updated_at = now()`,
      [DEFAULT_EMAIL, hash, 'Platform Super Admin']
    );
    console.log('Super Admin seed done.');
    console.log('  Email:', DEFAULT_EMAIL);
    console.log('  Password:', DEFAULT_PASSWORD);
  } catch (err) {
    console.error('Seed failed:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

seed();
