/**
 * Run the candidate-import worker and mail-delivery worker, then enqueue a mock CSV job.
 * Usage: npm run test:csv [or] TEST_ID=<uuid> tsx src/CsvAndMailService/testWorker.ts
 * If TEST_ID is not set, uses the first test for the org from the DB.
 */
import fs from 'fs';
import path from 'path';
import pool from '../db/client.js';
import { candidateImportQueue } from './queues/candidateImportQueue.js';
import { mailDeliveryQueue, mailDeliveryWorker } from './queues/mailQueue.js';
import './workers/invitationWorker.js';

const orgId = process.env.ORG_ID || '00000000-0000-0000-0000-000000000001';
const baseUrl = process.env.FRONTEND_URL || 'http://localhost:5173';

async function getTestIdAndName(): Promise<{ testId: string; testName: string }> {
  if (process.env.TEST_ID && process.env.TEST_NAME) {
    return { testId: process.env.TEST_ID, testName: process.env.TEST_NAME };
  }
  const r = await pool.query(
    'SELECT id, name FROM tests WHERE org_id = $1 ORDER BY created_at DESC LIMIT 1',
    [orgId]
  );
  if (r.rows.length === 0) {
    throw new Error('No test found for org. Create a test first or set TEST_ID and TEST_NAME.');
  }
  return { testId: r.rows[0].id, testName: r.rows[0].name };
}

async function runTest() {
  console.log('--- CSV Import + Mail Queue Test ---');

  const csvContent = `email,name,role,custom_field
alice@example.com,Alice Smith,Engineer,Extra1
bob@example.com,Bob Jones,Designer,Extra2
carol@example.com,Carol White,PM,Extra3
dave@example.com,Dave Brown,DevOps,
eve@example.com,Eve Davis,QA,Extra5
`;

  const { testId, testName } = await getTestIdAndName();
  console.log('Using test:', testId, testName);

  const mockCsvPath = path.join(process.cwd(), 'mock_candidates_test.csv');
  fs.writeFileSync(mockCsvPath, csvContent);
  console.log('Created mock CSV with 5 rows at', mockCsvPath);

  const job = await candidateImportQueue.add('import-job', {
    csvFilePath: mockCsvPath,
    orgId,
    testId,
    testName,
    expiresInDays: 7,
    baseUrl,
  });
  console.log('Enqueued import job:', job.id);

  await new Promise((r) => setTimeout(r, 8000));

  const mailCount = await mailDeliveryQueue.getJobCounts();
  console.log('Mail queue counts:', mailCount);
  console.log('Expected: 5 jobs in completed or waiting. Added:', (mailCount.waiting ?? 0) + (mailCount.completed ?? 0));

  await candidateImportQueue.close();
  mailDeliveryWorker.close();
  await mailDeliveryQueue.close();
  process.exit(0);
}

runTest().catch((e) => {
  console.error(e);
  process.exit(1);
});
