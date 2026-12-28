/** Deadlines in Pakistan time, and one reminder for each deadline that passes. */
const assert = require('node:assert/strict');

process.env.SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.SUPABASE_API_KEY ||= 'x';
const { composeReminder, deadlineEnds, deadlineText, isLate, planReminder } = require('./taskDeadlines');

const at = (text) => Date.parse(text);
assert.equal(deadlineEnds('2026-12-28'), at('2026-12-28T19:00:00Z'), 'a day ends at midnight in Pakistan');
assert.equal(deadlineEnds('2026-12-28T17:00'), at('2026-12-28T12:00:00Z'));
assert.ok(Number.isNaN(deadlineEnds('')) && Number.isNaN(deadlineEnds('soon')));
assert.equal(deadlineText('2026-12-28T17:00'), 'Mon, 28 Dec 2026, 5:00 PM');
assert.equal(deadlineText('2026-12-28'), 'Mon, 28 Dec 2026');
assert.equal(deadlineText(''), '');

const task = { id: 't1', title: 'Logo <b>', assignee_name: 'Ahmed', status: 'Pending', priority: 'Urgent', deadline: '2026-12-28T17:00' };
assert.ok(!isLate(task, at('2026-12-28T11:59:59Z')));
assert.ok(isLate(task, at('2026-12-28T12:00:00Z')));
assert.ok(isLate({ ...task, status: 'On Hold' }, at('2026-12-28T12:00:00Z')));
for (const status of ['Completed', 'Cancelled']) assert.ok(!isLate({ ...task, status }, at('2027-01-01T00:00:00Z')));
assert.ok(!isLate({ ...task, deadline: '' }, at('2027-01-01T00:00:00Z')));

const first = planReminder([task]);
assert.deepEqual([first.news.length, first.sent], [1, { t1: task.deadline }]);
assert.equal(planReminder([task], first.sent).news.length, 0, 'said once');
assert.equal(planReminder([{ ...task, deadline: '2026-12-29' }], first.sent).news.length, 1, 'a new deadline that passes is said again');
assert.deepEqual(planReminder([], first.sent).sent, {}, 'a finished task is forgotten');

const mail = composeReminder([task]);
assert.equal(mail.subject, 'Task not done: Logo <b>');
assert.match(mail.text, /With: Ahmed\nDeadline: Mon, 28 Dec 2026, 5:00 PM/);
assert.ok(!mail.html.includes('Logo <b>'));
assert.match(composeReminder([task, task]).subject, /^2 tasks/);
console.log('task deadlines ok');
