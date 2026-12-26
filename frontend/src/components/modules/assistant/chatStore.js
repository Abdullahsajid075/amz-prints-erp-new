/**
 * Saved chats, kept in this browser (IndexedDB) and not on the server: they hold pictures,
 * and the database has little transfer to spare. Each chat belongs to one staff login.
 */
const KEEP = 30;
let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('amz-erp-assistant', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('chats', { keyPath: 'key' });
      request.result.createObjectStore('titles', { keyPath: 'key' }).createIndex('userId', 'userId');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

/** Runs work(chats, titles) in one transaction and resolves with the result of the request it returns. */
async function run(mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['chats', 'titles'], mode);
    const request = work(tx.objectStore('chats'), tx.objectStore('titles'));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const keyOf = (userId, id) => `${userId}/${id}`;

/** This person's chats, newest first: [{ id, title, at }]. */
export async function listChats(userId) {
  const rows = await run('readonly', (_chats, titles) => titles.index('userId').getAll(userId));
  return rows.sort((a, b) => b.at - a.at);
}

export const readChat = (userId, id) => run('readonly', (chats) => chats.get(keyOf(userId, id)));

export const removeChats = (userId, ids) => run('readwrite', (chats, titles) => {
  ids.forEach((id) => { chats.delete(keyOf(userId, id)); titles.delete(keyOf(userId, id)); });
});

/** Saves a chat and drops the oldest ones past the limit. Returns the new list. */
export async function writeChat(record) {
  const key = keyOf(record.userId, record.id);
  await run('readwrite', (chats, titles) => {
    chats.put({ ...record, key });
    titles.put({ key, userId: record.userId, id: record.id, title: record.title, at: record.at });
  });
  const list = await listChats(record.userId);
  if (list.length > KEEP) await removeChats(record.userId, list.slice(KEEP).map((row) => row.id));
  return list.slice(0, KEEP);
}
