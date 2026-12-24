/**
 * Emails the customer when their order reaches a new stage.
 *
 * A change waits SEND_DELAY before it is sent, so a card dropped on the wrong
 * column and put back emails nobody. Waiting changes are small files next to
 * the photo cache: the hosting stops an idle server, and the next start picks
 * them up. Each holds the order's id and stage; the order itself is read
 * again just before sending.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { supabase } = require('../db');
const { folder, readFile, writeFile } = require('./photoCache');
const { isCancelledStatus, isPosOrder } = require('./deliveryWorkflow');
const { sendMail, mailConfigured, mailErrorText } = require('./mailer');
const { num, truthy } = require('./util');

const SEND_DELAY = Number(process.env.ORDER_EMAIL_DELAY_MS) || 60 * 1000;
const RETRY_AFTER = [1, 5, 15, 60].map((minutes) => minutes * 60 * 1000);
const GIVE_UP_AFTER = 24 * 60 * 60 * 1000;
const TRACK_URL = 'https://erp.amzprints.com/track/';

const STAGES = ['Pending', 'Order Received', 'Designing', 'Proof Approval', 'Printing', 'Ready for Delivery', 'Delivered'];
const CANCELLED = 'Cancelled';
const DEFAULT_EMAIL_STAGES = ['Order Received', 'Proof Approval', 'Ready for Delivery', 'Delivered'];

function stageOf(status) {
  const text = String(status || '').trim();
  if (isCancelledStatus(text)) return CANCELLED;
  if (/^ready$/i.test(text)) return 'Ready for Delivery';
  if (/^(finishing|packing|finishing and packing)$/i.test(text)) return 'Printing';
  if (/^(closed|completed?)$/i.test(text)) return 'Delivered';
  return STAGES.find((stage) => stage.toLowerCase() === text.toLowerCase()) || text;
}

const rank = (stage) => STAGES.indexOf(stage);

/** Stages the person chose in Settings. */
function emailStages(notifications) {
  if (typeof notifications === 'string') {
    try { return emailStages(JSON.parse(notifications)); } catch { return []; }
  }
  const saved = notifications && typeof notifications === 'object' ? notifications : {};
  if (!truthy(saved.emailOrderStatus, true)) return [];
  return Array.isArray(saved.emailStages) ? saved.emailStages : DEFAULT_EMAIL_STAGES;
}

/**
 * What should wait after an order moved to `to`. `from` is the stage the
 * customer last knew; `stage` is the one to email, or '' for none.
 */
function planEmail(waiting, { from, to }, stages) {
  const start = waiting ? waiting.from : from;
  if (to === start) return null;
  let stage = '';
  if (to === CANCELLED) stage = stages.includes(to) ? to : '';
  // Moving back, or taking back a cancellation, is a correction and not news.
  else if (start === CANCELLED || rank(to) < rank(start)) stage = '';
  else if (stages.includes(to)) stage = to;
  // Moved on already to a stage without an email: the earlier one still counts.
  else if (waiting?.stage && waiting.stage !== CANCELLED && rank(to) > rank(waiting.stage)) stage = waiting.stage;
  return { from: start, stage };
}

function stillTrue(stage, status) {
  const now = stageOf(status);
  if (stage === CANCELLED || now === CANCELLED) return stage === now;
  return rank(now) >= rank(stage);
}

/* ---------- waiting changes ---------- */

const PREFIX = 'order-email-';
const LOG = 'order-emails.json';
const fileName = (orderId) => `${PREFIX}${createHash('sha256').update(String(orderId)).digest('hex').slice(0, 24)}.json`;
const timers = new Map();

/** Removes a waiting change. Only one copy of the server gets true for it. */
function take(name) {
  try { fs.unlinkSync(path.join(folder(), name)); return true; } catch { return false; }
}

function wait(name, change) {
  if (!writeFile(name, change)) return false;
  schedule(name, change.at - Date.now());
  return true;
}

function schedule(name, delay) {
  clearTimeout(timers.get(name));
  timers.set(name, setTimeout(() => {
    timers.delete(name);
    sendWaiting(name).catch((error) => console.error('order email', error.message));
  }, Math.max(0, delay)).unref());
}

/** After a start: what the last run left behind. */
function resumeWaiting() {
  if (!mailConfigured() || !folder()) return;
  let names = [];
  try { names = fs.readdirSync(folder()); } catch { return; }
  names.filter((name) => name.startsWith(PREFIX) && name.endsWith('.json')).forEach((name) => {
    const change = readFile(name);
    if (change) schedule(name, change.at - Date.now());
  });
}

function addToLog(entry) {
  const items = readFile(LOG)?.items || [];
  writeFile(LOG, { items: [{ at: new Date().toISOString(), ...entry }, ...items].slice(0, 30) });
}

const recentEmails = () => readFile(LOG)?.items || [];

const validEmail = (value) => /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+\.[^\s@<>,;:"()]+$/.test(value);

/** The address on the order, or else the customer's. '' when there is none or they opted out. */
async function addressFor(order) {
  let customer = null;
  if (order.customer_id && order.customer_id !== 'cust_walkin') {
    const { data, error } = await supabase.from('customers').select('email,notify_email').eq('id', order.customer_id).maybeSingle();
    if (error) throw error;
    customer = data;
  }
  if (customer && !truthy(customer.notify_email, true)) return '';
  return [order.customer_email, customer?.email].map((value) => String(value || '').trim()).find(validEmail) || '';
}

/**
 * Called after an order was saved with a new status. Never throws: an email
 * problem must not fail the change itself.
 */
async function noteStageChange(order, previousStatus, notifications) {
  try {
    if (!order?.id || !mailConfigured()) return;
    if (isPosOrder(order) || String(order.doc_type || 'Order').toLowerCase() !== 'order') return;
    const from = previousStatus ? stageOf(previousStatus) : '';
    const to = stageOf(order.status);
    if (from === to) return;
    const name = fileName(order.id);
    const plan = planEmail(readFile(name), { from, to }, emailStages(notifications));
    if (!plan) {
      clearTimeout(timers.get(name));
      timers.delete(name);
      take(name);
      return;
    }
    const email = plan.stage ? await addressFor(order) : '';
    wait(name, {
      id: order.id, from: plan.from, stage: email ? plan.stage : '', to: email, since: Date.now(), at: Date.now() + SEND_DELAY, tries: 0,
    });
  } catch (error) {
    console.error('order email', error.message);
  }
}

/** For the message staff see after a change: the email that is about to go. */
function waitingEmail(orderId) {
  if (!mailConfigured()) return null;
  const change = readFile(fileName(orderId));
  return change?.stage && !change.tries ? { to: change.to, stage: change.stage } : null;
}

async function sendWaiting(name) {
  const change = readFile(name);
  if (!change) return;
  // Changed again since this timer was set, possibly by another copy of the server.
  if (change.at > Date.now() + 500) { schedule(name, change.at - Date.now()); return; }
  if (!take(name) || !change.stage || Date.now() - change.since > GIVE_UP_AFTER) return;
  let order = null;
  let to = change.to;
  try {
    const [found, settings] = await Promise.all([
      supabase.from('orders').select('*').eq('id', change.id).maybeSingle(),
      supabase.from('settings').select('key,value').in('key', ['company', 'notifications']),
    ]);
    if (found.error || settings.error) throw found.error || settings.error;
    order = found.data;
    const saved = Object.fromEntries((settings.data || []).map((row) => [row.key, row.value]));
    if (!order || !stillTrue(change.stage, order.status) || !emailStages(saved.notifications).includes(change.stage)) return;
    to = await addressFor(order);
    if (!to) return;
    const company = saved.company && typeof saved.company === 'object' ? saved.company : {};
    await sendMail({ to, fromName: company.name, ...composeEmail(order, change.stage, company, change.from) });
    addToLog({ order: order.order_id || order.id, stage: change.stage, to, ok: true });
  } catch (error) {
    const reason = mailErrorText(error);
    console.error('order email', error.code || '', error.message);
    const again = error.code !== 'EENVELOPE';
    addToLog({ order: order?.order_id || change.id, stage: change.stage, to, ok: false, error: reason, again });
    // A newer change may have been saved while this one was being sent.
    if (again && !readFile(name)) {
      wait(name, { ...change, tries: change.tries + 1, at: Date.now() + RETRY_AFTER[Math.min(change.tries, RETRY_AFTER.length - 1)] });
    }
  }
}

/* ---------- the email ---------- */

const MESSAGES = {
  'Order Received': ['We have received your order', 'Thank you for choosing us. Your order has been received and is now being processed. We will keep you updated until it is complete.'],
  Designing: ['Your order is being designed', 'Our creative team is preparing your artwork. We will let you know when the design is ready for your review.'],
  'Proof Approval': ['Your design is ready for approval', 'The design proof for your order is ready. Please contact us to review and approve it. Printing starts after your approval.'],
  Printing: ['Your order is being printed', 'Your order has been approved and is now in printing.'],
  'Ready for Delivery': ['Your order is ready', 'Your order is complete and ready for delivery or collection.'],
  Delivered: ['Your order has been delivered', 'Your order has been delivered. Thank you for trusting us. We look forward to serving you again.'],
  [CANCELLED]: ['Your order has been cancelled', 'Your order has been cancelled. If you think this is a mistake, please contact us.'],
};

const CONFIRMED = ['Your order is confirmed', 'Thank you for ordering from us. Your order has been confirmed and is now being processed. We will keep you updated until it is complete.'];

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const money = (value) => `Rs ${num(value).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;

function composeEmail(order, stage, company = {}, from = '') {
  // The website already sent its own "order placed" email for a Pending order.
  const [title, message] = (from === 'Pending' && stage === 'Order Received' && CONFIRMED) || MESSAGES[stage] || ['Your order has been updated', `Your order is now: ${stage}.`];
  const orderNo = order.order_id || order.id;
  const name = String(order.customer_name || '').trim() || 'Customer';
  const companyName = company.name || 'Amazon Printing Services';
  const website = String(company.website || 'amzprints.com').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const trackUrl = order.tracking_number ? TRACK_URL + encodeURIComponent(order.tracking_number) : '';
  const total = num(order.total_amount);
  const balance = Math.max(0, num(order.balance_amount));
  const rows = [['Order', orderNo], ['Status', stage]];
  if (order.tracking_number) rows.push(['Tracking no.', order.tracking_number]);
  if (total > 0 && stage !== CANCELLED) {
    rows.push(['Total', money(total)], ['Paid', money(Math.max(0, total - balance))], ['Balance', money(balance)]);
  }
  const contact = [company.address || 'King Road, Mandi Bahauddin', company.phone, website].filter(Boolean);
  return {
    subject: `${title} - ${orderNo} | ${companyName}`.replace(/\s+/g, ' '),
    text: [
      `Dear ${name},`, '', message, '',
      ...rows.map(([label, value]) => `${label}: ${value}`),
      ...(trackUrl ? ['', `Track your order: ${trackUrl}`] : []),
      '', companyName, ...contact,
    ].join('\n'),
    html: `<!doctype html><html><body style="margin:0;background:#f6f3f0;font-family:Arial,Helvetica,sans-serif;color:#24211e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3f0;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#c84208;color:#ffffff;padding:18px 24px;font-size:18px;font-weight:bold">${escapeHtml(companyName)}</td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${escapeHtml(title)}</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.6">Dear ${escapeHtml(name)},</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6">${escapeHtml(message)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e8e2dc;font-size:14px">
${rows.map(([label, value]) => `<tr><td style="padding:9px 0;border-bottom:1px solid #e8e2dc;color:#6b635c">${escapeHtml(label)}</td><td align="right" style="padding:9px 0;border-bottom:1px solid #e8e2dc;font-weight:bold">${escapeHtml(value)}</td></tr>`).join('\n')}
</table>
${trackUrl ? `<p style="margin:24px 0 0"><a href="${escapeHtml(trackUrl)}" style="display:inline-block;background:#c84208;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border-radius:8px">Track your order</a></p>` : ''}
</td></tr>
<tr><td style="padding:16px 24px;background:#faf8f6;color:#6b635c;font-size:12px;line-height:1.6">${contact.map(escapeHtml).join('<br>')}</td></tr>
</table></td></tr></table></body></html>`,
  };
}

module.exports = {
  noteStageChange, waitingEmail, resumeWaiting, recentEmails, emailStages, planEmail, stillTrue, stageOf, composeEmail, DEFAULT_EMAIL_STAGES,
};
