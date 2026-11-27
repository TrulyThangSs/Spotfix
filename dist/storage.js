let opening;
let account;
const writes = new Set();

export function selectDraftAccount(key, importDeviceDrafts = false) {
  if (typeof key !== 'string' || !key) throw new Error('A verified member account is required to use drafts.');
  if (account?.key === key) return;
  account = {key, importDeviceDrafts, migration:null, memory:new Map(), persisted:new Set()};
}
function draftAccount() {
  if (!account) throw new Error('Choose a member account before opening drafts.');
  return account;
}
function database() {
  if (!opening) opening = new Promise((resolve,reject) => {
    const request = indexedDB.open('snap-send-civic', 2);
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', {keyPath:'id'});
      const members = db.createObjectStore('memberDrafts', {keyPath:['member','draft.id']});
      members.createIndex('byMember', 'member');
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => { db.close(); opening = null; };
      resolve(db);
    };
    request.onblocked = () => { blocked = true; reject(Error('An earlier draft window is still using device storage.')); };
    request.onerror = () => reject(request.error);
  }).catch(error => { opening = null; throw error; });
  return opening;
}
function completed(transaction) {
  return new Promise((resolve,reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || Error('Draft storage was interrupted.'));
  });
}
// The original store had no account information. Only the verified private-preview owner
// can migrate it. Moving each record in the same transaction also preserves deletions on retry.
async function importDeviceDrafts(db, viewer) {
  const tx = db.transaction(['drafts','memberDrafts'], 'readwrite');
  const destination = tx.objectStore('memberDrafts');
  const source = tx.objectStore('drafts').openCursor();
  source.onsuccess = () => {
    const cursor = source.result;
    if (!cursor) return;
    const draft = cursor.value;
    const previous = destination.get([viewer.key,draft.id]);
    previous.onsuccess = () => {
      if (!previous.result || previous.result.draft.updated <= draft.updated) destination.put({member:viewer.key, draft});
      cursor.delete();
      cursor.continue();
    };
  };
  await completed(tx);
  viewer.importDeviceDrafts = false;
}
async function transaction(viewer, mode, run) {
  const db = await database();
  if (viewer.importDeviceDrafts) {
    viewer.migration ??= importDeviceDrafts(db,viewer).finally(() => { viewer.migration = null; });
    await viewer.migration;
  }
  const tx = db.transaction('memberDrafts', mode);
  const finished = completed(tx);
  const request = run(tx.objectStore('memberDrafts'));
  await finished;
  return request.result;
}
function newest(first, second) {
  return !first || (second && second.updated > first.updated) ? second : first;
}
export function saveDraft(draft) {
  if (!draft?.photo || draft.demo) return Promise.resolve(true);
  const viewer = draftAccount();
  const record = structuredClone(draft);
  viewer.memory.set(record.id,newest(record, viewer.memory.get(record.id)));
  const write = transaction(viewer,'readwrite', store => {
    const read = store.get([viewer.key,record.id]);
    read.onsuccess = () => {
      if (!read.result || read.result.draft.updated <= record.updated) store.put({member:viewer.key, draft:record});
    };
    return read;
  }).then(() => { viewer.persisted.add(record.id); return true; }, () => false);
  writes.add(write);
  write.finally(() => writes.delete(write));
  return write;
}
export function finishDraftWrites() {
  return Promise.allSettled([...writes]);
}
export async function getDraft(id) {
  const viewer = draftAccount();
  let record;
  try {
    record = (await transaction(viewer,'readonly',store => store.get([viewer.key,id])))?.draft;
    if (record) viewer.persisted.add(id);
    else if (viewer.persisted.delete(id)) viewer.memory.delete(id);
  } catch {}
  return structuredClone(newest(record,viewer.memory.get(id)));
}
export async function listDrafts() {
  const viewer = draftAccount();
  let records;
  try { records = await transaction(viewer,'readonly',store => store.index('byMember').getAll(viewer.key)); } catch {}
  const drafts = new Map((records || []).map(({draft}) => [draft.id,draft]));
  if (records) {
    for (const id of viewer.persisted) if (!drafts.has(id)) { viewer.persisted.delete(id); viewer.memory.delete(id); }
    for (const id of drafts.keys()) viewer.persisted.add(id);
  }
  for (const [id,draft] of viewer.memory) drafts.set(id, newest(drafts.get(id),draft));
  return [...drafts.values()].sort((a,b) => b.updated.localeCompare(a.updated));
}
export async function removeDraft(id) {
  const viewer = draftAccount();
  try { await transaction(viewer,'readwrite',store => store.delete([viewer.key,id])); }
  catch (error) { if (viewer.persisted.has(id) || !viewer.memory.has(id)) throw error; }
  viewer.memory.delete(id);
  viewer.persisted.delete(id);
}
