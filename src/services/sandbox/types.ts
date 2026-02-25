export type SandboxLanguage = 'javascript' | 'python' | 'java';

export interface ExecutionResult {
  stdout: string;
  stderr: string;
  executionTimeMs: number;
  exitCode: number;
  timedOut: boolean;
  error?: string;
}

export const SANDBOX_CONFIG = {
  memoryBytes: 128 * 1024 * 1024,
  nanoCpus: 500_000_000, // 0.5 CPU
  stopTimeoutSec: 5,
  tmpfsSize: '32m',
} as const;
