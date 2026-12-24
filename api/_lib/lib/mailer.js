/**
 * Sends email from the company mailbox (Gmail unless SMTP_HOST says otherwise).
 * SMTP_USER and SMTP_PASSWORD are set in Hostinger, never in the code.
 */
let transport = null;

const mailFrom = () => String(process.env.SMTP_USER || '').trim();
// Google shows an app password in four groups; the spaces are not part of it.
const mailPassword = () => String(process.env.SMTP_PASSWORD || '').replace(/\s+/g, '');
const mailConfigured = () => Boolean(mailFrom() && mailPassword());

async function sendMail({ to, subject, text, html, fromName }) {
  if (!mailConfigured()) throw new Error('Email is not set up on the server yet.');
  if (!transport) {
    const port = Number(process.env.SMTP_PORT) || 465;
    // Loaded here so that a problem with email can never stop the whole ERP.
    transport = require('nodemailer').createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: mailFrom(), pass: mailPassword() },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    });
  }
  return transport.sendMail({
    from: { name: fromName || 'Amazon Printing Services', address: mailFrom() },
    to: { name: '', address: to },
    subject,
    text,
    html,
  });
}

/** What staff see in Settings when an email did not go. */
function mailErrorText(error) {
  if (error?.code === 'EAUTH') return 'Gmail refused the login. Check SMTP_USER and the app password in Hostinger.';
  if (['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EDNS'].includes(error?.code)) return 'The server could not reach the mail server.';
  if (error?.code === 'EENVELOPE') return 'This email address was refused.';
  return String(error?.message || 'Email failed').slice(0, 160);
}

module.exports = { sendMail, mailConfigured, mailFrom, mailErrorText };
