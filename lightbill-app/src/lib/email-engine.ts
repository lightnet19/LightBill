import nodemailer from 'nodemailer';
import prisma from './prisma';

interface SendEmailParams {
  tenantId: string;
  to: string;
  subject: string;
  html: string;
}

/**
 * Mengirim email transaksional menggunakan SMTP (Nodemailer) atau Resend REST API.
 */
export async function sendEmail({
  tenantId,
  to,
  subject,
  html
}: SendEmailParams): Promise<boolean> {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId }
    });

    if (!tenant) {
      console.error(`[Email Engine] Tenant not found: ${tenantId}`);
      return false;
    }

    const {
      emailProvider,
      emailFromAddress,
      emailSmtpHost,
      emailSmtpPort,
      emailSmtpUser,
      emailSmtpPass,
      resendApiKey
    } = tenant;

    if (emailProvider === 'none' || !emailProvider) {
      console.warn(`[Email Engine] Email sending is disabled for tenant: ${tenantId}`);
      return false;
    }

    const fromAddress = emailFromAddress || 'noreply@lightbill.app';

    if (emailProvider === 'resend') {
      if (!resendApiKey) {
        console.error(`[Email Engine] Resend API Key is missing for tenant: ${tenantId}`);
        return false;
      }

      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [to],
          subject,
          html
        }),
        signal: AbortSignal.timeout(15_000)
      });

      const data = await response.json();
      if (!response.ok || !data.id) {
        console.error(`[Email Engine] Resend sending failed:`, data);
        return false;
      }

      console.log(`[Email Engine] Resend email sent successfully, ID: ${data.id}`);
      return true;
    }

    if (emailProvider === 'smtp') {
      if (!emailSmtpHost || !emailSmtpPort || !emailSmtpUser || !emailSmtpPass) {
        console.error(`[Email Engine] SMTP credentials missing for tenant: ${tenantId}`);
        return false;
      }

      const transporter = nodemailer.createTransport({
        host: emailSmtpHost,
        port: emailSmtpPort,
        secure: emailSmtpPort === 465,
        // The defaults wait minutes for a server that does not answer.
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
        auth: {
          user: emailSmtpUser,
          pass: emailSmtpPass
        }
      });

      const info = await transporter.sendMail({
        from: fromAddress,
        to,
        subject,
        html
      });

      console.log(`[Email Engine] SMTP email sent successfully, ID: ${info.messageId}`);
      return true;
    }

    console.warn(`[Email Engine] Unknown email provider: ${emailProvider}`);
    return false;
  } catch (error) {
    console.error('[Email Engine] Error sending email:', error);
    return false;
  }
}
