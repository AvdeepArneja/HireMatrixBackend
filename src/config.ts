import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  database: { url: process.env.DATABASE_URL! },
  redis: { url: process.env.REDIS_URL || 'redis://localhost:6379' },
  inviteSecret: process.env.INVITE_SECRET!,
  authSecret: process.env.AUTH_SECRET || process.env.INVITE_SECRET || 'dev-auth-secret-change-in-production',
  email: {
    resendApiKey: process.env.RESEND_API_KEY,
    from: process.env.EMAIL_FROM || 'noreply@hirematrix.dev',
  },
  frontendUrl: process.env.FRONTEND_URL || process.env.APP_URL || 'http://localhost:5173',
  execution: {
    apiUrl: process.env.EXECUTION_API_URL || 'http://localhost:2358',
    apiKey: process.env.EXECUTION_API_KEY,
    timeLimitMs: Number(process.env.EXECUTION_TIME_LIMIT_MS) || 2000,
    memoryMb: Number(process.env.EXECUTION_MEMORY_MB) || 256,
  },
} as const;
