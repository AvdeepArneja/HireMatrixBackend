import { Queue } from 'bullmq';
import { connection } from './connection.js';

export interface CandidateImportJobData {
  csvFilePath: string;
  orgId: string;
  testId: string;
  testName: string;
  expiresInDays: number;
  baseUrl: string;
}

export const candidateImportQueue = new Queue<CandidateImportJobData>('candidate-import-queue', {
  connection,
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: { count: 500 },
  },
});
