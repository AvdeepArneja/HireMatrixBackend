import { Queue, Worker, Job } from 'bullmq';
import { connection } from './connection.js';
import { Resend } from 'resend';

const resendApiKey = process.env.RESEND_API_KEY;
const fromEmail = process.env.EMAIL_FROM || 'noreply@hirematrix.dev';
const resend = resendApiKey ? new Resend(resendApiKey) : null;

export const mailDeliveryQueue = new Queue('mail-delivery-queue', {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: { count: 1000 },
  },
});

export interface MailJobContext {
  email: string;
  name: string;
  attemptUrl: string;
  otp: string;
  orgId: string;
  testName: string;
  customFields?: Record<string, unknown>;
}

export const dispatchMailJob = async (context: MailJobContext): Promise<void> => {
  await mailDeliveryQueue.add('send-invitation', context, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
  });
};

/** Worker that sends invitation email with test link only (no OTP for now) */
export const mailDeliveryWorker = new Worker<MailJobContext>(
  'mail-delivery-queue',
  async (job: Job<MailJobContext>) => {
    const { email, name, attemptUrl, testName } = job.data;
    const subject = `Your assessment: ${testName}`;
    const html = `
      <p>Hi${name ? ` ${name}` : ''},</p>
      <p>You have been invited to take the assessment: <strong>${testName}</strong>.</p>
      <p><a href="${attemptUrl}">Click here to start the test</a></p>
      <p>If you did not expect this email, you can ignore it.</p>
    `;
    if (resend) {
      const { data, error } = await resend.emails.send({
        from: fromEmail,
        to: email,
        subject,
        html,
      });
      if (error) throw new Error(String(error.message));
      console.log(`[MailWorker] Sent to ${email} (id: ${data?.id ?? 'n/a'})`);
    } else {
      console.log(`[MailWorker] Would send to ${email}: ${subject} | Link: ${attemptUrl}`);
    }
    return { success: true };
  },
  { connection }
);

mailDeliveryWorker.on('failed', (job, err) => {
  console.error(`[MailWorker] Job ${job?.id} failed:`, err.message);
});
