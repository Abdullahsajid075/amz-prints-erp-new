/**
 * The assistant's conversation. It lives outside the page, so an answer keeps coming
 * while another screen is open. A reload, or another person signing in, starts afresh.
 */
import { useSyncExternalStore } from 'react';
import { assistantAPI } from '@/services/api';
import { saveCard } from './saveCard';

// The server takes 4 MB per request, and the whole conversation travels with each one.
const MAX_CHAT_CHARS = 3800000;

const emptyChat = (userId = '') => ({ userId, items: [], history: [], notes: [], busy: false, retry: null });
let chat = emptyChat();
let serial = 0;
const listeners = new Set();

function update(patch) {
  chat = { ...chat, ...patch };
  listeners.forEach((listener) => listener());
}
const addItem = (item) => update({ items: [...chat.items, { key: `m_${serial += 1}`, ...item }] });
const changeCard = (cardId, patch) => update({
  items: chat.items.map((item) => (item.card?.id === cardId ? { ...item, ...patch } : item)),
});

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useAssistantChat = () => useSyncExternalStore(subscribe, () => chat);

export function startChat(userId) {
  update(emptyChat(userId));
}
export function openChatFor(userId) {
  if (chat.userId !== userId) startChat(userId);
}

const isOpenCard = (item) => item.card && (item.state === 'open' || item.state === 'failed');

function addCard(card, files) {
  if (card.replaces) {
    const old = chat.items.findLast((item) => isOpenCard(item) && item.card.kind === card.kind);
    if (old) changeCard(old.card.id, { state: 'replaced' });
  }
  addItem({ card, files, state: 'open' });
}

const errorText = (err) => err?.response?.data?.message || err?.message || 'Something went wrong. Try again.';

/** Asks until it is the person's turn again. The server does one short step per call. */
async function run(question, files) {
  const mine = chat.userId;
  let current = chat.history;
  let next = question;
  // A chat that was cleared or handed to someone else meanwhile must not get this answer.
  const gone = () => chat.userId !== mine || chat.history !== current;
  update({ busy: true, retry: null });
  try {
    for (let done = false; !done;) {
      const body = { history: current, ...next, ...(next ? { saved: chat.notes } : {}) };
      if (JSON.stringify(body).length > MAX_CHAT_CHARS) throw new Error('This chat has become too long. Start a new chat.');
      const sentNotes = next ? chat.notes : [];
      const { data } = await assistantAPI.chat(body);
      if (gone()) return;
      next = null;
      done = data.done;
      current = [...current, ...data.append];
      update({ history: current, notes: chat.notes.filter((note) => !sentNotes.includes(note)) });
      if (data.reply) addItem({ from: 'assistant', text: data.reply });
      data.cards.forEach((card) => addCard(card, files));
    }
    update({ busy: false });
  } catch (err) {
    if (gone()) return;
    addItem({ from: 'error', text: errorText(err) });
    update({ busy: false, retry: { question: next, files } });
  }
}

/** pictures: [{ file, src }], where src is the reduced picture as a data URL. */
export function ask(message, pictures = []) {
  if (chat.busy) return;
  addItem({ from: 'user', text: message, pictures: pictures.map((picture) => picture.src) });
  run({ message, images: pictures.map((picture) => picture.src) }, pictures.map((picture) => picture.file));
}

export function askAgain() {
  const { retry, busy, items } = chat;
  if (busy || !retry) return;
  update({ items: items.filter((item, index) => !(item.from === 'error' && index === items.length - 1)) });
  run(retry.question, retry.files);
}

export async function confirmCard(item) {
  if (!isOpenCard(chat.items.find((other) => other.key === item.key) || {})) return;
  const { id } = item.card;
  const mine = chat.userId;
  changeCard(id, { state: 'saving', problem: '' });
  try {
    const result = await saveCard(item.card, item.files);
    if (chat.userId !== mine) return;
    changeCard(id, { state: 'saved', result });
    update({ notes: [...chat.notes, result.note] });
  } catch (err) {
    changeCard(id, { state: 'failed', problem: errorText(err) });
  }
}

export function dismissCard(item) {
  changeCard(item.card.id, { state: 'dismissed' });
  update({ notes: [...chat.notes, `The person closed the card "${item.card.title}" without saving it.`] });
}
