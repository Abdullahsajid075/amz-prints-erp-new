/**
 * The assistant's conversation. It lives outside the window, so an answer keeps coming
 * while the window is closed or another screen is open. Every change is saved (chatStore.js),
 * so a reload carries on where it stopped.
 */
import { useSyncExternalStore } from 'react';
import { assistantAPI, ordersAPI } from '@/services/api';
import { loadCalculatorRates } from '@/services/calculatorRates';
import { isCancelledOrderStatus } from '@/utils/constants';
import { confirmCancelOrder } from '@/utils/confirmCancelOrder';
import { ratesForAgent } from '@/utils/printingCostEngine';
import { listChats, readChat, removeChats, writeChat } from './chatStore';
import { saveCard } from './saveCard';

// The server takes 4 MB per request, and the whole conversation travels with each one.
const MAX_CHAT_CHARS = 3800000;
const REOPEN_WITHIN = 12 * 3600 * 1000;

const STEPS = {
  find_products: 'Checking products',
  find_customers: 'Checking customers',
  find_vendors: 'Checking vendors',
  find_orders: 'Checking orders',
  find_invoices: 'Checking invoices',
  find_records: 'Checking the records',
  find_tasks: 'Checking the tasks',
  make_document: 'Making the document',
  calculator_rates: 'Checking the rates',
  calculate: 'Working out the price',
  business_summary: 'Adding up the numbers',
};

const NOTHING_TO_SAVE = ['costing', 'document'];

let serial = 0;
const newId = (prefix) => `${prefix}_${Date.now().toString(36)}_${serial += 1}`;
const emptyChat = () => ({ id: newId('chat'), title: '', items: [], history: [], notes: [], busy: '', retry: null, typing: '' });

let chat = { userId: '', chats: [], loading: false, summoned: 0, ...emptyChat() };
/** Goes up whenever the running answer is no longer wanted. */
let turn = 0;
const listeners = new Set();

function update(patch) {
  chat = { ...chat, ...patch };
  listeners.forEach((listener) => listener());
}
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useAssistantChat = () => useSyncExternalStore(subscribe, () => chat);

let warned = false;
function save() {
  const { userId, id, title, items, history, notes, retry } = chat;
  if (!userId || !items.length) return;
  writeChat({ userId, id, title, items, history, notes, retry, at: Date.now() })
    .then((chats) => { if (chat.userId === userId) update({ chats }); })
    .catch((err) => { if (!warned) console.warn('Chats cannot be kept in this browser', err); warned = true; });
}

const addItem = (item) => {
  const key = newId('m');
  update({ items: [...chat.items, { key, ...item }] });
  return key;
};
const changeCard = (cardId, patch) => update({
  items: chat.items.map((item) => (item.card?.id === cardId ? { ...item, ...patch } : item)),
});

// ---- Chats ----

export async function openChatsFor(userId) {
  if (!userId || chat.userId === userId) return;
  turn += 1;
  update({ ...emptyChat(), userId, chats: [], loading: true });
  try {
    const chats = await listChats(userId);
    if (chat.userId !== userId) return;
    update({ chats });
    if (chats[0] && Date.now() - chats[0].at < REOPEN_WITHIN) await openChat(chats[0].id);
  } catch (err) {
    console.warn('Saved chats could not be read', err);
  } finally {
    if (chat.userId === userId) update({ loading: false });
  }
}

export function newChat() {
  stop();
  update(emptyChat());
}

export async function openChat(id) {
  if (chat.id === id) return;
  stop();
  const { userId } = chat;
  const mine = turn;
  const saved = await readChat(userId, id);
  if (!saved || mine !== turn || chat.userId !== userId) return;
  update({
    ...emptyChat(),
    id,
    title: saved.title,
    history: saved.history,
    notes: saved.notes,
    retry: saved.retry,
    items: saved.items.map((item) => (item.state === 'saving' || (item.auto && item.state === 'open')
      ? { ...item, auto: false, state: 'failed', problem: 'The page closed while this was being saved. Press Save again; it will not be saved twice.' }
      : item)),
  });
}

/** Deletes the given chats, or all of this person's. */
export async function deleteChats(ids = chat.chats.map((row) => row.id)) {
  const { userId } = chat;
  if (ids.includes(chat.id)) newChat();
  update({ chats: chat.chats.filter((row) => !ids.includes(row.id)) });
  await removeChats(userId, ids);
}

// ---- Asking ----

const isOpenCard = (item) => item.card && (item.state === 'open' || item.state === 'failed');

function addCard(card, files, auto) {
  if (card.replaces) {
    const old = chat.items.findLast((item) => isOpenCard(item) && item.card.kind === card.kind);
    if (old) changeCard(old.card.id, { state: 'replaced' });
  }
  addItem({ card, files, auto, state: 'open' });
}

const errorText = (err) => err?.response?.data?.message || err?.message || 'Something went wrong. Try again.';

/** The oldest pictures make room when a long chat no longer fits in one request. */
function makeFit(body) {
  let size = JSON.stringify(body).length;
  if (size <= MAX_CHAT_CHARS) return body;
  const history = body.history.map((message) => ({
    ...message,
    parts: message.parts.map((part) => {
      if (!part.inlineData || size <= MAX_CHAT_CHARS) return part;
      size -= part.inlineData.data.length;
      return { text: '[An earlier picture that is no longer attached]' };
    }),
  }));
  if (size > MAX_CHAT_CHARS) throw new Error('This chat has become too long. Start a new chat.');
  return { ...body, history };
}

/** Asks until it is the person's turn again. The server does one short step per call. */
async function run(question, files) {
  turn += 1;
  const mine = turn;
  let next = question;
  update({ busy: question?.images?.length ? 'Looking at the picture' : 'Thinking', retry: { question, files } });
  save();
  try {
    const calculator = ratesForAgent((await loadCalculatorRates()).values);
    if (mine !== turn) return;
    for (let done = false; !done;) {
      const sentNotes = next ? chat.notes : [];
      const { data } = await assistantAPI.chat(makeFit({ calculator, history: chat.history, ...next, ...(next ? { saved: sentNotes } : {}) }));
      if (mine !== turn) return;
      next = null;
      done = data.done;
      const calls = data.append.flatMap((message) => message.parts).map((part) => part.functionCall?.name).filter(Boolean);
      update({
        history: [...chat.history, ...data.append],
        notes: chat.notes.filter((note) => !sentNotes.includes(note)),
        busy: done ? '' : (STEPS[calls.at(-1)] || 'Getting it ready'),
        retry: done ? null : { question: null, files },
      });
      if (data.reply) update({ typing: addItem({ from: 'assistant', text: data.reply }) });
      const toSave = data.saveNow ? data.cards.filter((card) => !NOTHING_TO_SAVE.includes(card.kind)) : [];
      data.cards.forEach((card) => addCard(card, files, toSave.includes(card)));
      save();
      // An admin's word is enough. One after the other, because the next may build on the last.
      for (const card of toSave) {
        if (mine !== turn) return;
        update({ busy: 'Saving' });
        await confirmCard(chat.items.findLast((item) => item.card?.id === card.id));
      }
      if (mine !== turn) return;
      if (toSave.length) update({ busy: 'Thinking' });
    }
  } catch (err) {
    if (mine !== turn) return;
    addItem({ from: 'error', text: errorText(err) });
    update({ busy: '', retry: { question: next, files } });
    save();
  }
}

/** pictures: [{ file, src }], where src is the reduced picture as a data URL. */
export function ask(message, pictures = []) {
  if (chat.busy || chat.loading) return;
  if (!chat.title) update({ title: message.slice(0, 80) || 'Picture' });
  // An answer stopped half way still needs its end, so that the turns alternate.
  if (chat.history.at(-1)?.role === 'user') update({ history: [...chat.history, { role: 'model', parts: [{ text: '(Stopped.)' }] }] });
  addItem({ from: 'user', text: message, pictures: pictures.map((picture) => picture.src) });
  run({ message, images: pictures.map((picture) => picture.src) }, pictures.map((picture) => picture.file));
}

/** A question asked on another screen gets a chat of its own, and the window opens. */
export function askFromScreen(message) {
  newChat();
  ask(message);
  update({ summoned: chat.summoned + 1 });
}

export function askAgain() {
  const { retry, busy, items } = chat;
  if (busy || !retry) return;
  update({ items: items.filter((item, index) => !(item.from === 'error' && index === items.length - 1)) });
  run(retry.question, retry.files);
}

/** The newest answer has been seen, so it does not play again. */
export const answerSeen = () => { if (chat.typing) update({ typing: '' }); };

/** Drops the answer that is on its way. The question can be asked again. */
export function stop() {
  if (!chat.busy) return;
  turn += 1;
  // Cards still waiting their turn are saved only if the person presses Save.
  update({ busy: '', items: chat.items.map((item) => (item.auto && item.state === 'open' ? { ...item, auto: false } : item)) });
  save();
}

// ---- Cards ----

/** Tells the AI in its own turn what came of a card that was saved for it. */
const answerCall = (cardId, outcome) => chat.history.map((message) => (message.role !== 'user' ? message : {
  ...message,
  parts: message.parts.map((part) => (part.functionResponse?.response?.output?.card?.id === cardId
    ? { functionResponse: { ...part.functionResponse, response: { output: { ...part.functionResponse.response.output, ...outcome } } } }
    : part)),
}));

/** Cancelling is asked first, also for an admin, whose other cards save themselves. */
async function keepsOrder({ kind, save: change }) {
  if (kind !== 'order_status' || !isCancelledOrderStatus(change.status)) return false;
  const { data } = await ordersAPI.getById(change.orderId);
  return !isCancelledOrderStatus(data.status) && !(await confirmCancelOrder(data));
}

export async function confirmCard(item) {
  if (!isOpenCard(chat.items.find((other) => other.key === item.key) || {})) return;
  const { id } = item.card;
  const mine = chat.id;
  changeCard(id, { state: 'saving', problem: '' });
  save();
  let patch;
  let note;
  try {
    if (await keepsOrder(item.card)) {
      patch = { state: 'dismissed', problem: 'The person was asked and chose to keep the order. Do not cancel it unless they ask again.' };
    } else {
      const result = await saveCard(item.card, item.files);
      patch = { state: 'saved', result };
      note = result.note;
    }
  } catch (err) {
    patch = { state: 'failed', problem: errorText(err) };
  }
  // Another chat is open by now: this card asks to press Save again, which finds the saved row.
  if (chat.id !== mine) return;
  changeCard(id, patch);
  if (item.auto) update({ history: answerCall(id, note ? { saved: true, result: [note, patch.result.warning].filter(Boolean).join(' ') } : { saved: false, not_saved_because: patch.problem }) });
  else if (note || patch.state === 'dismissed') update({ notes: [...chat.notes, note || patch.problem] });
  save();
}

export function dismissCard(item) {
  changeCard(item.card.id, { state: 'dismissed' });
  update({ notes: [...chat.notes, `The person closed the card "${item.card.title}" without saving it.`] });
  save();
}
