/**
 * Run a single migration file by name.
 * Usage: npx tsx src/db/runMigrationFile.ts 08_org_feature_flags
 */
import 'dotenv/config';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const name = process.argv[2] || '08_org_feature_flags';
const sqlPath = path.join(__dirname, `${name}.sql`);

async function run() {
  const sql = readFileSync(sqlPath, 'utf-8');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
    await client.query(sql);
    console.log(`Ran ${name}.sql`);
  } catch (err) {
    console.error(err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

run();
