import test from 'node:test';
import assert from 'node:assert/strict';

const draft = (id, name, updated = '2026-10-23') => ({id, name, photo:'photo', updated});

// Records from old releases were keyed by id. This fixture exercises only the IndexedDB
// operations used by the migration, including cursor continuation and transaction rollback.
function device(legacy) {
  const stores = new Map([['drafts',new Map(legacy.map(value => [value.id,value]))]]);
  let version = 1, failNextWrite = false;
  const db = {
    objectStoreNames:{contains:name => stores.has(name)},
    createObjectStore(name) { stores.set(name,new Map()); return {createIndex() {}}; },
    transaction(names, mode) {
      const working = new Map([].concat(names).map(name => [name,new Map(stores.get(name))]));
      const tx = {};
      let pending = 0, failed = false;
      function operation(read, request = {}) {
        ++pending;
        queueMicrotask(() => {
          if (failed) return;
          try { request.result = read(); request.onsuccess?.(); }
          catch (error) { failed = true; tx.error = error; tx.onabort?.(); return; }
          if (--pending === 0) {
            if (mode === 'readwrite') for (const [name,rows] of working) stores.set(name,rows);
            tx.oncomplete?.();
          }
        });
        return request;
      }
      tx.objectStore = name => {
        const rows = working.get(name);
        const key = parts => JSON.stringify(parts);
        return {
          get:parts => operation(() => rows.get(key(parts))),
          put:row => operation(() => {
            if (failNextWrite) { failNextWrite = false; throw Error('Interrupted write'); }
            rows.set(key([row.member,row.draft.id]),structuredClone(row));
          }),
          delete:parts => operation(() => rows.delete(key(parts))),
          index:() => ({getAll:member => operation(() => [...rows.values()].filter(item => item.member === member))}),
          openCursor() {
            const remaining = [...rows.entries()];
            const cursor = {};
            function next() {
              operation(() => {
                const pair = remaining.shift();
                if (!pair) return null;
                return {value:pair[1], delete:() => operation(() => rows.delete(pair[0])), continue:next};
              },cursor);
            }
            next();
            return cursor;
          }
        };
      };
      return tx;
    }
  };
  return {
    open(name, nextVersion) {
      assert.equal(name,'snap-send-civic');
      const req = {result:db};
      queueMicrotask(() => {
        if (nextVersion > version) { version = nextVersion; req.onupgradeneeded(); }
        req.onsuccess();
      });
      return req;
    },
    oldCount:() => stores.get('drafts').size,
    interrupt:() => { failNextWrite = true; }
  };
}

test('member drafts isolate all operations and the verified owner can migrate old photos exactly once', async t => {
  const old = draft('same-id','Original photo');
  const store = device([old]);
  const previous = globalThis.indexedDB;
  globalThis.indexedDB = store;
  t.after(() => { if (previous) globalThis.indexedDB = previous; else delete globalThis.indexedDB; });
  const storage = await import('../dist/storage.js?isolation');
  await assert.rejects(storage.listDrafts(), /member account/);
  storage.selectDraftAccount('new-member');
  assert.deepEqual(await storage.listDrafts(), []);
  assert.equal(await storage.getDraft(old.id),undefined);
  await storage.saveDraft(draft(old.id,'A different photo'));
  assert.equal(store.oldCount(),1);
  storage.selectDraftAccount('verified-owner',true);
  store.interrupt();
  assert.deepEqual(await storage.listDrafts(),[]);
  assert.equal(store.oldCount(),1,'A failed migration rolled back the legacy deletion');
  assert.deepEqual(await storage.getDraft(old.id),old);
  assert.equal(store.oldCount(),0);
  await storage.removeDraft(old.id);
  storage.selectDraftAccount('new-member');
  assert.equal((await storage.getDraft(old.id)).name,'A different photo');
  storage.selectDraftAccount('verified-owner',true);
  assert.deepEqual(await storage.listDrafts(),[],'Returning does not resurrect a deleted migrated draft');
});

test('memory-only drafts never carry over when the member changes', async () => {
  const storage = await import('../dist/storage.js?memory');
  storage.selectDraftAccount('first');
  const photo = draft('same-id','Offline photo');
  assert.equal(await storage.saveDraft(photo), false);
  await storage.finishDraftWrites();
  assert.deepEqual(await storage.getDraft(photo.id),photo);
  storage.selectDraftAccount('second');
  assert.equal(await storage.getDraft(photo.id),undefined);
  assert.deepEqual(await storage.listDrafts(),[]);
});
