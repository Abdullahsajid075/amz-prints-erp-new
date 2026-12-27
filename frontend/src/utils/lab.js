/** Rules of the Printing Lab screens. No imports, so its test can load this file. */

export const WORK = { TODO: 'Pending', WORKING: 'In Progress', DONE: 'Completed' };
export const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
export const TASK_STATUSES = ['Pending', 'In Progress', 'On Hold', 'Completed', 'Cancelled'];

const ymd = (value) => (/^\d{4}-\d{2}-\d{2}/.test(String(value || '')) ? String(value).slice(0, 10) : '');
const days = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/** How far a date is, in words, and whether it needs attention. */
export function dueInfo(value, today) {
  const date = ymd(value);
  if (!date) return { date: '', text: 'No date', tone: 'none' };
  const left = days(today, date);
  if (left < 0) return { date, text: left === -1 ? '1 day late' : `${-left} days late`, tone: 'late' };
  if (left === 0) return { date, text: 'Today', tone: 'today' };
  if (left === 1) return { date, text: 'Tomorrow', tone: 'soon' };
  return { date, text: `In ${left} days`, tone: 'later' };
}

export const isOpenTask = (task) => !['Completed', 'Cancelled'].includes(task.status);

/** The highest priority among the people on a job. */
export const jobPriority = (job) => job.assignees.reduce(
  (top, { priority }) => (PRIORITIES.indexOf(priority) > PRIORITIES.indexOf(top) ? priority : top), 'Low',
);

/** Urgent work first, then the nearest date; work without a date comes last. */
function byUrgency(priorityOf, dateOf) {
  const rank = (row) => (priorityOf(row) === 'Urgent' ? 0 : 1);
  return (a, b) => rank(a) - rank(b) || (ymd(dateOf(a)) || '9999').localeCompare(ymd(dateOf(b)) || '9999');
}
export const sortJobs = (jobs) => [...jobs].sort(byUrgency(jobPriority, (job) => job.deliveryDate));
export const sortTasks = (tasks) => [...tasks].sort(byUrgency((task) => task.priority, (task) => task.deadline));

/** The tab a job is on. An admin sees whether it is with someone; a worker sees their own progress. */
export function jobTab(job, admin) {
  if (!admin) return { [WORK.WORKING]: 'working', [WORK.DONE]: 'done' }[job.mine?.status] || 'todo';
  if (!job.assignees.length) return 'waiting';
  return job.assignees.every((person) => person.status === WORK.DONE) ? 'finished' : 'given';
}

export const jobTabs = (admin) => (admin
  ? [['waiting', 'Not given'], ['given', 'In work'], ['finished', 'Work done']]
  : [['todo', 'To do'], ['working', 'Working'], ['done', 'Done']]);

/** Open work of each person: how many orders, and how many of them are late. */
export function workload(jobs, today) {
  const people = new Map();
  jobs.forEach((job) => job.assignees.forEach((person) => {
    const key = person.id || person.name;
    const row = people.get(key) || { key, name: person.name, open: 0, late: 0 };
    if (person.status !== WORK.DONE) {
      row.open += 1;
      if (dueInfo(job.deliveryDate, today).tone === 'late') row.late += 1;
    }
    people.set(key, row);
  }));
  return [...people.values()].sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}

export const matchesJob = (job, query) => {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = [job.orderId, job.customerName, job.remarks, ...job.lines.map((line) => `${line.name} ${line.size}`), ...job.assignees.map((person) => person.name)]
    .join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
};
