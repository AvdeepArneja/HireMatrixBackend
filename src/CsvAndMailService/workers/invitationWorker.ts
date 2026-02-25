import { Worker, Job } from 'bullmq';
import { connection } from '../queues/connection.js';
import { parseCandidateCsv } from '../services/csvProcessor.js';
import { createInviteAndGetLink } from '../services/inviteService.js';
import { dispatchMailJob } from '../queues/mailQueue.js';
import type { CandidateImportJobData } from '../queues/candidateImportQueue.js';
import pool from '../../db/client.js';

export type { CandidateImportJobData };

const candidateImportWorker = new Worker<CandidateImportJobData>(
  'candidate-import-queue',
  async (job: Job<CandidateImportJobData>) => {
    const { csvFilePath, orgId, testId, testName, expiresInDays, baseUrl } = job.data;

    const fs = await import('fs');
    if (!fs.existsSync(csvFilePath)) {
      throw new Error(`CSV file not found at path: ${csvFilePath}`);
    }

    const { validRows, failedRows } = await parseCandidateCsv(csvFilePath);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + expiresInDays);

    let processedCount = 0;
    for (const row of validRows) {
      try {
        const { email, name, ...customFields } = row;
        const { attemptUrl, otp } = await createInviteAndGetLink({
          testId,
          orgId,
          email,
          name: name || null,
          expiresAt,
          baseUrl,
        });

        await dispatchMailJob({
          email,
          name: name || '',
          attemptUrl,
          otp,
          orgId,
          testName,
          customFields: Object.keys(customFields).length ? customFields : undefined,
        });
        processedCount++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[Job ${job.id}] Error for ${row.email}:`, message);
        failedRows.push({
          row: processedCount + failedRows.length + 1,
          error: message,
          data: row,
        });
      }
    }

    // Update import_job_logs so recruiter can see failed rows
    const bullmqJobId = String(job.id);
    await pool.query(
      `UPDATE import_job_logs SET status = 'completed', processed_count = $1, failed_count = $2, failed_rows = $3::jsonb, updated_at = now()
       WHERE bullmq_job_id = $4`,
      [processedCount, failedRows.length, JSON.stringify(failedRows), bullmqJobId]
    );

    return {
      success: true,
      processedCount,
      failedCount: failedRows.length,
      failedRows,
    };
  },
  {
    connection,
    concurrency: 2,
  }
);

candidateImportWorker.on('completed', (job: Job) => {
  console.log(`[CandidateImport] Job ${job.id} completed.`);
});

candidateImportWorker.on('failed', (job: Job | undefined, err: Error) => {
  console.error(`[CandidateImport] Job ${job?.id} failed:`, err.message);
  if (job) {
    const bullmqJobId = String(job.id);
    pool.query(
      `UPDATE import_job_logs SET status = 'failed', updated_at = now() WHERE bullmq_job_id = $1`,
      [bullmqJobId]
    ).catch(() => {});
  }
});

console.log('Candidate Import Worker is running...');
export { candidateImportWorker };
