import assert from 'node:assert/strict';
import { dueInfo, jobTab, matchesJob, sortJobs, workload } from './lab.js';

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
console.log('lab.selftest passed');
