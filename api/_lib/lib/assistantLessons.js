/**
 * What admins have taught the assistant, such as offset rates and how a job is priced.
 * Kept in settings, so every login and device gets the same answers.
 */
const LESSONS_KEY = 'assistant_lessons';
const MAX_LESSONS = 300;
const MAX_LESSON_TEXT = 1500;
// All of it goes with every question, so its size is what each question costs.
const MAX_ALL_TEXT = 60000;

const problem = (message) => Object.assign(new Error(message), { statusCode: 400 });
const clean = (value, max) => String(value ?? '').trim().slice(0, max);

function lessonsOf(settings) {
  const saved = settings && settings[LESSONS_KEY];
  return Array.isArray(saved) ? saved : [];
}

/** Adds or replaces the lessons in `save` by id, and drops the ids in `forget`. */
function changeLessons(lessons, { save = [], forget = [] } = {}, by = '') {
  if (!Array.isArray(save) || !Array.isArray(forget)) throw problem('This could not be read.');
  const changed = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  forget.forEach((lessonId) => changed.delete(lessonId));
  save.forEach((item) => {
    const lessonId = clean(item?.id, 80);
    const topic = clean(item?.topic, 60);
    const text = String(item?.text ?? '').trim();
    if (!lessonId || !topic || !text) throw problem('Every lesson needs a topic and a text.');
    if (text.length > MAX_LESSON_TEXT) throw problem(`One lesson can have up to ${MAX_LESSON_TEXT} letters. Split "${topic}" into parts.`);
    changed.set(lessonId, { id: lessonId, topic, text, by: clean(by, 80), at: new Date().toISOString() });
  });
  const next = [...changed.values()];
  if (next.length > MAX_LESSONS || next.reduce((sum, { topic, text }) => sum + topic.length + text.length, 0) > MAX_ALL_TEXT) {
    throw problem('The AI Agent’s memory is full. Remove lessons that are no longer needed first.');
  }
  return next;
}

module.exports = { LESSONS_KEY, changeLessons, lessonsOf };
