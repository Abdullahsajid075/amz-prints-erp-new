import assert from 'node:assert/strict';
import { createTracker } from './unsaved.js';

const box = (type, value, notData = false) => ({
  type, value, isConnected: true, matches: (selector) => (selector.includes('type="search"') ? notData : true),
});
const listeners = {};
const form = {
  addEventListener: (name, run) => { listeners[name] = run; },
  removeEventListener: (name) => { delete listeners[name]; },
};
const type = (target, value) => {
  listeners.focusin({ target });
  target.value = value;
  listeners.input({ target });
};

const tracker = createTracker();
const stop = tracker.watch(form);
const name = box('text', '');
type(name, 'Bilal');
assert.equal(tracker.isDirty(), true, 'typed text counts');
type(name, '');
assert.equal(tracker.isDirty(), false, 'text removed again does not');

const amount = box('number', '0');
type(amount, '');
assert.equal(tracker.isDirty(), false, 'an emptied 0 is still 0');
type(amount, '500');
assert.equal(tracker.isDirty(), true);
tracker.clear();
assert.equal(tracker.isDirty(), false, 'saving starts over');

type(box('text', '', true), 'ali');
assert.equal(tracker.isDirty(), false, 'a search box is not data');

const line = box('text', '');
type(line, 'Notes');
line.isConnected = false;
assert.equal(tracker.isDirty(), true, 'a box that is no longer shown still counts');
tracker.clear();
tracker.mark();
assert.equal(tracker.isDirty(), true, 'a picked option counts');
stop();
assert.deepEqual(listeners, {});
console.log('unsaved self-test passed');
