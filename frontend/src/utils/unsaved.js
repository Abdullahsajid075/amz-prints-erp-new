/**
 * Knows whether a form holds something the person entered and has not saved.
 * It watches the boxes themselves, so values the form loads or fills in do not count.
 */
const NOT_DATA = '[type="search"], [data-not-form-data], [data-not-form-data] *';
const trackers = new Set();
let leavingOnPurpose = false;

const valueOf = (field) => {
  if (field.type === 'checkbox' || field.type === 'radio') return String(field.checked);
  // An emptied amount and a 0 are the same entry.
  if (field.type === 'number') return String(Number(field.value) || 0);
  return field.value;
};
const isField = (el) => el.matches?.('input, textarea, select') && !el.matches(NOT_DATA);

export function createTracker() {
  const fields = new Map();
  let marked = false;

  const remember = ({ target }) => {
    if (isField(target) && !fields.has(target)) fields.set(target, { before: valueOf(target), last: valueOf(target) });
  };
  const changed = ({ target }) => {
    if (!isField(target)) return;
    const entry = fields.get(target);
    if (target.type === 'file' || !entry) marked = true;
    else entry.last = valueOf(target);
  };

  return {
    /** For choices that are not typed: a picked product, a list option, a switch. */
    mark: () => { marked = true; },
    clear: () => { marked = false; fields.clear(); },
    isDirty: () => marked || [...fields].some(([field, { before, last }]) => (
      (field.isConnected ? valueOf(field) : last) !== before
    )),
    /** Starts watching an element, and returns how to stop. */
    watch(element) {
      element.addEventListener('focusin', remember);
      element.addEventListener('beforeinput', remember, true);
      element.addEventListener('input', changed);
      return () => {
        element.removeEventListener('focusin', remember);
        element.removeEventListener('beforeinput', remember, true);
        element.removeEventListener('input', changed);
      };
    },
  };
}

/** While registered, a form also blocks leaving the page. Returns how to unregister. */
export function registerTracker(tracker) {
  trackers.add(tracker);
  return () => trackers.delete(tracker);
}

export const hasUnsaved = () => [...trackers].some((tracker) => tracker.isDirty());
export const clearUnsaved = () => trackers.forEach((tracker) => tracker.clear());

/** Opening another app through a link looks like leaving the page to the browser. */
export function openAppLink(url) {
  leavingOnPurpose = true;
  window.setTimeout(() => { leavingOnPurpose = false; }, 1000);
  window.location.href = url;
}

/** Closing or refreshing the tab. The browser shows its own message here; ours is not allowed. */
export function warnBeforeUnload(event) {
  if (!leavingOnPurpose && hasUnsaved()) event.preventDefault();
}
