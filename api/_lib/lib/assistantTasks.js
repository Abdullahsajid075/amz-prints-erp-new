/** The assistant's work with internal tasks. Only for admins: they see and give the tasks of everyone. */
const { id, num } = require('./util');
const { deadlineEnds, deadlineText, isLate } = require('./taskDeadlines');

const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const STATUSES = ['Pending', 'In Progress', 'On Hold', 'Completed', 'Cancelled'];
const FILTERS = ['open', 'late', 'without_deadline', 'finished'];
const isOpen = (task) => !['Completed', 'Cancelled'].includes(task.status);

module.exports = ({ fail, text, isDate, wantItems, matches }) => {
  const findPerson = (people, key) => people.find((person) => String(person.id) === String(key))
    || fail(`There is no person with the id "${text(key, 60)}". Use an id from the people list of find_tasks.`);

  function wantDeadline({ deadline, time }, name, before = '') {
    const day = deadline == null ? String(before).slice(0, 10) : text(deadline, 10);
    if (!isDate(day)) fail(`${name}: give the deadline as YYYY-MM-DD.`);
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail(`${name}: give the time as HH:MM on the 24 hour clock, such as 17:00.`);
    const value = time ? `${day}T${time}` : day;
    if (deadlineEnds(value) <= Date.now()) fail(`${name}: the deadline ${value} has already passed. Give a later one.`);
    return value;
  }
  function wantPriority(value) {
    if (!PRIORITIES.includes(value)) fail(`priority must be one of: ${PRIORITIES.join(', ')}.`);
    return value;
  }

  return {
    lookups: {
      async find_tasks({ query, state, person }, { read }) {
        const [tasks, people] = await Promise.all([read('/tasks'), read('/lab/people')]);
        const rows = tasks.filter((task) => matches([task.title, task.assigneeName, task.description], query)
          && (!person || task.assigneeId === person)
          && (!state || {
            open: isOpen(task), late: isLate(task), without_deadline: isOpen(task) && !task.deadline, finished: !isOpen(task),
          }[state]));
        const now = Date.now();
        return {
          found: rows.length,
          tasks: rows.slice(0, 40).map((task) => ({
            id: task.id,
            title: task.title,
            description: text(task.description, 200) || undefined,
            given_to: task.assigneeName || 'nobody yet',
            priority: task.priority,
            status: task.status,
            deadline: deadlineText(task.deadline) || 'none',
            late: isLate(task, now) || undefined,
          })),
          people: people.map(({ id: key, name, role }) => {
            const theirs = tasks.filter((task) => task.assigneeId === key && isOpen(task));
            return { id: key, name, role: role || undefined, open_tasks: theirs.length, late_tasks: num(theirs.filter((task) => isLate(task, now)).length) };
          }),
        };
      },
    },

    cards: {
      async prepare_tasks(input, { read }) {
        const people = await read('/lab/people');
        const made = id('task');
        const items = wantItems(input.tasks, 20, 'task').map((task, index) => {
          const title = text(task.title, 200) || fail('Give every task a title.');
          const person = task.person ? findPerson(people, task.person) : null;
          return {
            id: `${made}_${index + 1}`,
            title,
            description: text(task.description, 2000),
            assigneeId: person?.id || '',
            assigneeName: person?.name || '',
            priority: task.priority ? wantPriority(task.priority) : 'Medium',
            status: 'Pending',
            deadline: wantDeadline(task, title),
          };
        });
        return {
          kind: 'tasks',
          title: items.length === 1 ? 'New task' : `${items.length} new tasks`,
          details: items.map((task) => ({
            label: task.assigneeName || 'Not given yet',
            value: [task.title, `Deadline ${deadlineText(task.deadline)}`, task.priority !== 'Medium' && `${task.priority} priority`].filter(Boolean).join('\n'),
          })),
          lines: [],
          save: { items },
        };
      },

      async prepare_task_edit(input, { read }) {
        const [tasks, people] = await Promise.all([read('/tasks'), read('/lab/people')]);
        const items = wantItems(input.changes, 40, 'task').map((change) => {
          const task = tasks.find((row) => String(row.id) === String(change.task)) || fail(`There is no task with the id "${text(change.task, 80)}". Use find_tasks.`);
          const next = {};
          const said = [];
          if (change.title != null) { next.title = text(change.title, 200) || fail('The title cannot be empty.'); said.push(`Title: ${next.title}`); }
          if (change.description != null) { next.description = text(change.description, 2000); said.push('New description'); }
          if (change.person != null) {
            const person = findPerson(people, change.person);
            next.assigneeId = person.id;
            next.assigneeName = person.name;
            said.push(`Given to ${person.name}`);
          }
          if (change.priority != null) { next.priority = wantPriority(change.priority); said.push(`Priority ${next.priority}`); }
          if (change.deadline != null || change.time != null) {
            next.deadline = wantDeadline(change, task.title, task.deadline);
            said.push(`Deadline ${deadlineText(next.deadline)}${task.deadline ? ` (was ${deadlineText(task.deadline)})` : ''}`);
          }
          if (change.status != null) {
            if (!STATUSES.includes(change.status)) fail(`status must be one of: ${STATUSES.join(', ')}.`);
            next.status = change.status;
            said.push(`Status ${next.status}`);
          }
          if (!said.length) fail(`${task.title}: give what changes.`);
          return { id: task.id, title: task.title, change: next, said };
        });
        return {
          kind: 'task_edit',
          title: items.length === 1 ? 'Change task' : `Change ${items.length} tasks`,
          details: items.map(({ title, said }) => ({ label: title, value: said.join('\n') })),
          lines: [],
          save: { items: items.map(({ id: taskId, change }) => ({ id: taskId, change })) },
        };
      },
    },

    tools: ({ str, list, object }) => {
      const fields = {
        description: str('What has to be done, only if there is more to say than the title.'),
        person: str('Who does it: their id from the people list of find_tasks.'),
        priority: { type: 'string', enum: PRIORITIES },
        time: str('Time of the deadline in Pakistan, HH:MM on the 24 hour clock. Without it the deadline is the end of that day.'),
      };
      return [
        {
          name: 'find_tasks',
          description: 'Look up the internal tasks of everyone: who has them, status, deadline and which are late. Also lists the people who can be given a task, with how many open and late tasks each has.',
          input_schema: object({
            query: str('Words from the task or the name of a person, in English letters.'),
            state: { type: 'string', enum: FILTERS },
            person: str('Only tasks of this person, by id.'),
          }),
        },
        {
          name: 'prepare_tasks',
          description: 'Prepare one or more new internal tasks, each with its deadline, as a card.',
          input_schema: object({
            tasks: list(object({ title: str('Short title of the work.'), ...fields, deadline: str('YYYY-MM-DD.') }, ['title', 'deadline'])),
          }, ['tasks']),
        },
        {
          name: 'prepare_task_edit',
          description: 'Prepare changes to saved internal tasks as a card: deadline, person, priority, status, title or description. Give only what changes.',
          input_schema: object({
            changes: list(object({
              task: str('Id of the task, from find_tasks.'), title: str('New title.'), ...fields, deadline: str('New deadline, YYYY-MM-DD.'), status: { type: 'string', enum: STATUSES },
            }, ['task'])),
          }, ['changes']),
        },
      ];
    },
  };
};
