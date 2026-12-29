/** What the emails to employees share: the address of the ERP, checks, and the look of the email. */
const ERP_URL = String(process.env.ERP_URL || 'https://erp.amzprints.com').replace(/\/+$/, '');

const plain = (value) => String(value ?? '').trim();
const isEmail = (value) => /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+\.[^\s@<>,;:"()]+$/.test(plain(value));
const hasLeft = (employee) => /inactive|resign|terminat|left/i.test(plain(employee?.status));

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function letterEmail({ name, companyName, title, message, button, link, after = '' }) {
  return {
    subject: `${title} | ${companyName}`.replace(/\s+/g, ' '),
    text: [`Dear ${name},`, '', message, '', `${button}: ${link}`, ...(after ? ['', after] : []), '', companyName].join('\n'),
    html: `<!doctype html><html><body style="margin:0;background:#f6f3f0;font-family:Arial,Helvetica,sans-serif;color:#24211e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3f0;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#c84208;color:#ffffff;padding:18px 24px;font-size:18px;font-weight:bold">${escapeHtml(companyName)}</td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${escapeHtml(title)}</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.6">Dear ${escapeHtml(name)},</p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.6">${escapeHtml(message)}</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#c84208;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border-radius:8px">${escapeHtml(button)}</a></p>
${after ? `<p style="margin:0;font-size:13px;line-height:1.6;color:#6b635c">${escapeHtml(after)}</p>` : ''}
</td></tr></table></td></tr></table></body></html>`,
  };
}

module.exports = { ERP_URL, isEmail, hasLeft, letterEmail };
