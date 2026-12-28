/**
 * Tells the admin when an internal task is not done by its deadline: one email for each
 * deadline that passes, and the list the admin's open screens ask for.
 *
 * A deadline is text: "2026-12-28", which lasts until the end of that day, or
 * "2026-12-28T17:00". Both are Pakistan time. The AI is not needed for any of this.
 *
 * The hosting stops an idle server, so no timer would be reliable: every request looks, and a
 * cron job on the hosting makes one every 5 minutes, also when nobody has the ERP open.
 */
const { supabase } = require('../db');
const { readAll } = require('./readAll');
const { cachedRead, clearCache } = require('./memoCache');
const { settingsItems } = require('./opsStore');
const { sendMail, mailConfigured, mailFrom, mailErrorText } = require('./mailer');
const { truthy } = require('./util');

const REMINDERS_KEY = 'task_reminders';
const LATE_CACHE = 'tasks:late';
const LOOK_EVERY = 60 * 1000;
const RETRY_AFTER = 15 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const BOARD_URL = 'https://erp.amzprints.com/tasks?deadline=overdue';

/** The moment a deadline has passed, or NaN when there is none. */
function deadlineEnds(deadline) {
  const [, day, time] = String(deadline || '').match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})$)?/) || [];
  if (!day) return NaN;
  return time ? Date.parse(`${day}T${time}:00+05:00`) : Date.parse(`${day}T00:00:00+05:00`) + DAY;
}
const isOpen = (row) => !['Completed', 'Cancelled'].includes(row.status);
const isLate = (row, now = Date.now()) => isOpen(row) && deadlineEnds(row.deadline) <= now;

const dayText = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const timeText = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit' });
/** "Mon, 28 Dec 2026, 5:00 PM" */
function deadlineText(deadline) {
  const day = Date.parse(`${String(deadline || '').slice(0, 10)}T00:00:00+05:00`);
  if (Number.isNaN(day)) return '';
  const timed = /T\d{2}:\d{2}$/.test(deadline);
  return dayText.format(day) + (timed ? `, ${timeText.format(deadlineEnds(deadline))}` : '');
}

/** Open tasks past their deadline, the longest late first. Orders in the Printing Lab have no deadline here. */
async function lateTasks(now = Date.now()) {
  const rows = await cachedRead(LATE_CACHE, async () => {
    try {
      return await readAll('internal_tasks', 'id,title,assignee_name,priority,status,deadline', (query) => query
        .neq('deadline', '').not('status', 'in', '("Completed","Cancelled")'));
    } catch (error) {
      if (!/does not exist|Could not find the table|schema cache/i.test(error.message)) throw error;
      return settingsItems('internal_tasks');
    }
  }, LOOK_EVERY);
  return rows.filter((row) => isLate(row, now)).sort((a, b) => deadlineEnds(a.deadline) - deadlineEnds(b.deadline));
}
/** After a task was changed. */
const tasksChanged = () => clearCache(LATE_CACHE);

const validEmail = (value) => /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+\.[^\s@<>,;:"()]+$/.test(value);
/** Where the reminder goes: the address in Settings, or else the company's own mailbox. '' when it is off. */
function reminderAddress(notifications) {
  const saved = notifications && typeof notifications === 'object' ? notifications : {};
  if (!mailConfigured() || !truthy(saved.taskReminders, true)) return '';
  const chosen = String(saved.taskReminderEmail || '').trim();
  return validEmail(chosen) ? chosen : mailFrom();
}

/** Which late tasks are news, and what to remember. A task finished, or given more time, is forgotten. */
function planReminder(late, sent = {}) {
  return {
    news: late.filter((row) => sent[row.id] !== row.deadline),
    sent: Object.fromEntries(late.map((row) => [row.id, row.deadline])),
  };
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
function composeReminder(tasks) {
  const count = tasks.length;
  const title = count === 1 ? `Task not done: ${tasks[0].title}` : `${count} tasks are not done on time`;
  const facts = (row) => [
    `With: ${row.assignee_name || 'nobody yet'}`, `Deadline: ${deadlineText(row.deadline)}`, `Status: ${row.status || 'Pending'}`,
    ...(['High', 'Urgent'].includes(row.priority) ? [`Priority: ${row.priority}`] : []),
  ];
  return {
    subject: title.replace(/\s+/g, ' ').slice(0, 150),
    text: [
      'The deadline has passed and the work is not done.', '',
      ...tasks.flatMap((row) => [row.title, ...facts(row), '']),
      `Open the tasks: ${BOARD_URL}`,
    ].join('\n'),
    html: `<!doctype html><html><body style="margin:0;background:#f6f3f0;font-family:Arial,Helvetica,sans-serif;color:#24211e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3f0;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#b91c1c;color:#ffffff;padding:16px 24px;font-size:17px;font-weight:bold">${escapeHtml(title)}</td></tr>
<tr><td style="padding:20px 24px">
<p style="margin:0 0 14px;font-size:15px;line-height:1.5">The deadline has passed and the work is not done.</p>
${tasks.map((row) => `<div style="border-top:1px solid #e8e2dc;padding:12px 0;font-size:14px;line-height:1.6"><b style="font-size:15px">${escapeHtml(row.title)}</b><br>${facts(row).map(escapeHtml).join('<br>')}</div>`).join('\n')}
<p style="margin:16px 0 0"><a href="${escapeHtml(BOARD_URL)}" style="display:inline-block;background:#c84208;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border-radius:8px">Open the tasks</a></p>
</td></tr></table></td></tr></table></body></html>`,
  };
}

/** Saves only if nobody else did since `row` was read, so two copies of the server send one email. */
async function saveState(row, value) {
  const next = { key: REMINDERS_KEY, value, updated_at: new Date().toISOString() };
  const { data, error } = row
    ? await supabase.from('settings').update(next).eq('key', REMINDERS_KEY).eq('updated_at', row.updated_at).select('updated_at')
    : await supabase.from('settings').insert(next).select('updated_at');
  if (error?.code === '23505') return null;
  if (error) throw error;
  return data[0] || null;
}

async function remindOfLateTasks() {
  const late = await lateTasks();
  const { data, error } = await supabase.from('settings').select('key,value,updated_at').in('key', ['notifications', REMINDERS_KEY]);
  if (error) throw error;
  const row = data.find((entry) => entry.key === REMINDERS_KEY);
  const state = row?.value || {};
  const to = reminderAddress(data.find((entry) => entry.key === 'notifications')?.value);
  if (!to || (state.retryAt && Date.now() < state.retryAt)) return;
  const { news, sent } = planReminder(late, state.sent);
  if (!news.length) {
    if (Object.keys(state.sent || {}).length !== late.length) await saveState(row, { ...state, sent });
    return;
  }
  // Noted before it is sent: another copy of the server must not send the same one.
  const mine = await saveState(row, { ...state, sent, retryAt: 0 });
  if (!mine) return;
  try {
    await sendMail({ to, fromName: 'AMZ ERP', ...composeReminder(news) });
    await saveState(mine, { sent, retryAt: 0, last: { at: new Date().toISOString(), to, count: news.length } });
  } catch (problem) {
    console.error('task reminder', problem.code || '', problem.message);
    await saveState(mine, { ...state, retryAt: Date.now() + RETRY_AFTER, last: { at: new Date().toISOString(), to, count: news.length, error: mailErrorText(problem) } });
  }
}

let lookedAt = 0;
let running = false;
/** Called on every request, so it must cost nothing and never fail. */
function remindIfDue() {
  if (running || Date.now() - lookedAt < LOOK_EVERY || !mailConfigured()) return;
  lookedAt = Date.now();
  running = true;
  remindOfLateTasks().catch((error) => console.error('task reminder', error.message)).finally(() => { running = false; });
}

/** For Settings: whether reminders can be emailed, and how the last one went. */
async function reminderStatus() {
  const { data } = await supabase.from('settings').select('value').eq('key', REMINDERS_KEY).maybeSingle();
  return { configured: mailConfigured(), from: mailFrom(), last: data?.value?.last || null };
}

module.exports = {
  REMINDERS_KEY, composeReminder, deadlineEnds, deadlineText, isLate, lateTasks, planReminder, remindIfDue, remindOfLateTasks, reminderStatus, tasksChanged,
};
