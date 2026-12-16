import 'server-only';
import nodemailer from 'nodemailer';

export async function sendAuthEmail(to: string, subject: string, url: string) {
  console.info('[auth-mail] Send requested');
  try {
  const { SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) throw new Error('SMTP configuration is missing.');
  const port = Number(SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid SMTP port.');
  const local = ['localhost', '127.0.0.1'].includes(SMTP_HOST);
  if (!local && (!SMTP_USER || !SMTP_PASSWORD)) throw new Error('Remote SMTP credentials are required.');
  const transport = nodemailer.createTransport({
    host: SMTP_HOST, port, secure: port === 465,
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
    requireTLS: !local && port !== 465,
    auth: SMTP_USER && SMTP_PASSWORD ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
  });
  console.info('[auth-mail] Connecting', { host: SMTP_HOST, port });
  const result = await transport.sendMail({ from: SMTP_FROM, to, subject, text: subject + '\n\n' + url });
  console.info('[auth-mail] SMTP accepted', { accepted: result.accepted.length, rejected: result.rejected.length });
  } catch (error) {
    const details = error as { code?: string; responseCode?: number; command?: string };
    console.error('[auth-mail] Send failed', { code: details.code, responseCode: details.responseCode, command: details.command });
    throw error;
  }
}
