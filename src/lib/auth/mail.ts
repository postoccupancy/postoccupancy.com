import 'server-only';
import nodemailer from 'nodemailer';

export async function sendAuthEmail(to: string, subject: string, url: string) {
  const { SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) throw new Error('SMTP configuration is missing.');
  const port = Number(SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid SMTP port.');
  const local = ['localhost', '127.0.0.1'].includes(SMTP_HOST);
  if (!local && (!SMTP_USER || !SMTP_PASSWORD)) throw new Error('Remote SMTP credentials are required.');
  const transport = nodemailer.createTransport({
    host: SMTP_HOST, port, secure: port === 465,
    requireTLS: !local && port !== 465,
    auth: SMTP_USER && SMTP_PASSWORD ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
  });
  await transport.sendMail({ from: SMTP_FROM, to, subject, text: subject + '\n\n' + url });
}
