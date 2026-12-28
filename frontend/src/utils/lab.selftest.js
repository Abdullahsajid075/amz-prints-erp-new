import assert from 'node:assert/strict';
import { dueInfo, isLateTask, jobTab, matchesJob, sortJobs, sortTasks, workload } from './lab.js';
import { newlyLate } from './lateTasks.js';

const today = '2026-12-31';
assert.deepEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-05', ''].map((date) => dueInfo(date, today).text),
  ['2 days late', '1 day late', 'Today', 'Tomorrow', 'In 5 days', 'No date']);

const person = (id, status = 'Pending', priority = 'Medium') => ({ id, name: id, status, priority });
const job = (id, deliveryDate, ...assignees) => ({ id, orderId: id, deliveryDate, assignees, lines: [{ name: 'Book', size: 'A5' }], customerName: 'Test' });
const late = job('late', '2026-12-29', person('ali'));
const none = job('none', '', person('ali', 'Completed'), person('bilal'));
const urgent = job('urgent', '2027-01-20', person('bilal', 'Completed', 'Urgent'));
const free = job('free', '2026-12-31');
assert.deepEqual(sortJobs([none, free, urgent, late]).map((row) => row.id), ['urgent', 'late', 'free', 'none']);
assert.deepEqual([late, none, urgent, free].map((row) => jobTab(row, true)), ['given', 'given', 'finished', 'waiting']);
assert.equal(jobTab({ ...late, mine: person('ali', 'In Progress') }, false), 'working');
assert.deepEqual(workload([late, none, urgent, free], today).map((row) => [row.name, row.open, row.late]), [['ali', 1, 1], ['bilal', 1, 0]]);
assert.deepEqual([matchesJob(late, 'book ali'), matchesJob(late, 'bilal')], [true, false]);

// A deadline with a time is late from that minute, one without it only on the next day.
const before = Date.parse('2026-12-28T11:59:00Z');
const after = Date.parse('2026-12-28T12:00:00Z');
assert.deepEqual(dueInfo('2026-12-28T17:00', '2026-12-28', before), { date: '2026-12-28', text: 'Today, 5:00 PM', tone: 'today' });
assert.equal(dueInfo('2026-12-28T17:00', '2026-12-28', after).text, 'Late since 5:00 PM');
assert.equal(dueInfo('2026-12-28', '2026-12-28', after).tone, 'today');
assert.equal(dueInfo('2026-12-29T00:30', '2026-12-28', after).text, 'Tomorrow, 12:30 AM');
assert.equal(dueInfo('2026-12-27T17:00', '2026-12-28', after).text, '1 day late');
assert.equal(isLateTask({ status: 'Completed', deadline: '2026-01-01' }, '2026-12-28', after), false);
assert.deepEqual(sortTasks([{ id: 1, deadline: '2026-12-28' }, { id: 2, deadline: '' }, { id: 3, deadline: '2026-12-28T09:00' }]).map((row) => row.id), [3, 1, 2]);

// Each deadline is shown once; one that was moved and passes again is shown again.
const seen = newlyLate([{ id: 'a', deadline: '2026-12-28' }], {});
assert.equal(seen.news.length, 1);
assert.equal(newlyLate([{ id: 'a', deadline: '2026-12-28' }], seen.seen).news.length, 0);
assert.equal(newlyLate([{ id: 'a', deadline: '2026-12-29' }], seen.seen).news.length, 1);
console.log('lab.selftest passed');
