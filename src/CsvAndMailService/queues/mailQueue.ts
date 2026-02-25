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

/** Escape HTML to prevent XSS in email body (test name, candidate name). */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Worker that sends invitation email with test link only (no OTP for now) */
export const mailDeliveryWorker = new Worker<MailJobContext>(
  'mail-delivery-queue',
  async (job: Job<MailJobContext>) => {
    const { email, name, attemptUrl, testName } = job.data;
    const subject = `You're invited: ${testName}`;
    const safeName = name ? escapeHtml(name.trim()) : '';
    const safeTestName = escapeHtml(testName.trim());
    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Assessment invitation</title>
</head>
<body style="margin:0; padding:0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; font-size: 16px; line-height: 1.5; color: #1a1a1a; background-color: #f5f5f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f5f5f5; padding: 24px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 560px; background-color: #ffffff; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.08);">
          <tr>
            <td style="padding: 32px 32px 24px 32px;">
              <h1 style="margin:0 0 8px 0; font-size: 20px; font-weight: 600; color: #111;">Assessment invitation</h1>
              <p style="margin:0; font-size: 14px; color: #666;">HireMatrix</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 0 32px 24px 32px;">
              <p style="margin:0 0 16px 0;">Hi${safeName ? ` ${safeName}` : ''},</p>
              <p style="margin:0 0 24px 0;">You have been invited to complete the following assessment:</p>
              <p style="margin:0 0 24px 0; font-weight: 600; font-size: 17px; color: #1a1a1a;">${safeTestName}</p>
              <p style="margin:0 0 24px 0;">Use the button below to open your unique link and start when you're ready. Do not share this link with anyone else.</p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 0 0 24px 0;">
                <tr>
                  <td style="border-radius: 6px; background-color: #2563eb;">
                    <a href="${attemptUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 12px 24px; font-size: 16px; font-weight: 600; color: #ffffff; text-decoration: none;">Start assessment</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0; font-size: 14px; color: #666;">If the button doesn't work, copy and paste this link into your browser:</p>
              <p style="margin:8px 0 0 0; font-size: 14px; word-break: break-all;"><a href="${attemptUrl}" style="color: #2563eb; text-decoration: none;">${attemptUrl}</a></p>
            </td>
          </tr>
          <tr>
            <td style="padding: 24px 32px 32px 32px; border-top: 1px solid #eee;">
              <p style="margin:0; font-size: 13px; color: #888;">If you didn't expect this email, you can safely ignore it.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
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
