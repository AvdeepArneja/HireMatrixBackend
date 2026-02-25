/**
 * Read backend/candidates.csv and trigger import via API.
 * Prereqs: Backend running (npm run dev:backend), Workers running (npm run worker:csv).
 * Usage: TEST_ID=<uuid> tsx src/CsvAndMailService/testCsvUpload.ts
 *        Or run without TEST_ID to use the first test returned by the API.
 */
import fs from 'fs';
import path from 'path';

const API_BASE = process.env.API_URL || 'http://localhost:3000';
const AUTH_HEADER = { Authorization: 'Bearer dev' };

async function main() {
  const csvPath = path.join(process.cwd(), 'candidates.csv');
  if (!fs.existsSync(csvPath)) {
    console.error('candidates.csv not found in backend folder.');
    process.exit(1);
  }
  const csvContent = fs.readFileSync(csvPath, 'utf8');
  console.log('Read candidates.csv:', csvContent.split('\n').length, 'lines');

  let testId = process.env.TEST_ID;
  if (!testId) {
    const res = await fetch(`${API_BASE}/api/org/tests`, { headers: AUTH_HEADER });
    if (!res.ok) {
      console.error('Failed to list tests:', res.status, await res.text());
      process.exit(1);
    }
    const tests = (await res.json()) as Array<{ id: string; name: string }>;
    if (!tests?.length) {
      console.error('No tests found. Create an assessment first.');
      process.exit(1);
    }
    testId = tests[0].id;
    console.log('Using first test:', testId, tests[0].name);
  }

  const importRes = await fetch(`${API_BASE}/api/org/tests/${testId}/import-csv`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...AUTH_HEADER },
    body: JSON.stringify({ csv: csvContent, expires_in_days: 7 }),
  });

  if (!importRes.ok) {
    const err = await importRes.text();
    console.error('Import failed:', importRes.status, err);
    process.exit(1);
  }

  const data = await importRes.json();
  console.log('Import job queued:', data);
  console.log('Check worker logs for processing. After a few seconds, GET /api/org/tests/' + testId + '/import-jobs to see result.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
