/** Late tasks not shown yet, and what to remember: a deadline that was moved and passes again is news. */
export const newlyLate = (tasks, seen) => ({
  news: tasks.filter((task) => seen[task.id] !== task.deadline),
  seen: Object.fromEntries(tasks.map((task) => [task.id, task.deadline])),
});
