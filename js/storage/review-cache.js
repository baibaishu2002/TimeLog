(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  TL.storage = TL.storage || {};

  var DB_NAME = 'timelog-review-cache';
  var DB_VERSION = 1;
  var DB_STORE = 'entries';
  var dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB 不可用'));
        return;
      }
      var request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          var store = db.createObjectStore(DB_STORE, { keyPath: 'id' });
          store.createIndex('dirId', 'dirId', { unique: false });
        }
      };
      request.onsuccess = function () {
        var db = request.result;
        db.onversionchange = function () {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = function () {
        dbPromise = null;
        reject(request.error || new Error('IndexedDB 打开失败'));
      };
      request.onblocked = function () {
        dbPromise = null;
        reject(new Error('IndexedDB 被其他页面占用'));
      };
    });
    return dbPromise;
  }

  function requestResult(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error('IndexedDB 请求失败')); };
    });
  }

  function transactionDone(tx) {
    return new Promise(function (resolve, reject) {
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { reject(tx.error || new Error('IndexedDB 事务失败')); };
      tx.onabort = function () { reject(tx.error || new Error('IndexedDB 事务中止')); };
    });
  }

  function entryId(dirId, date) {
    return dirId + '|' + date;
  }

  function toStoredValue(record) {
    return {
      exists: true,
      hash: record.hash || null,
      record: record.record,
      warnings: Array.isArray(record.warnings) ? record.warnings : [],
      size: record.size === undefined ? null : record.size,
      modified: record.modified === undefined ? null : record.modified
    };
  }

  async function getRange(dirId, startDate, endDate) {
    if (!dirId || !startDate || !endDate) return new Map();
    var db = await openDb();
    var tx = db.transaction(DB_STORE, 'readonly');
    var store = tx.objectStore(DB_STORE);
    var records = await requestResult(
      store.getAll(IDBKeyRange.bound(entryId(dirId, startDate), entryId(dirId, endDate) + '\uffff'))
    );
    var result = new Map();
    for (var i = 0; i < records.length; i += 1) {
      var record = records[i];
      if (!record || record.dirId !== dirId || !record.record) continue;
      if (record.date < startDate || record.date > endDate) continue;
      result.set(record.date, toStoredValue(record));
    }
    return result;
  }

  async function putMany(dirId, items) {
    if (!dirId || !items || !items.length) return;
    var db = await openDb();
    var tx = db.transaction(DB_STORE, 'readwrite');
    var store = tx.objectStore(DB_STORE);
    for (var i = 0; i < items.length; i += 1) {
      var item = items[i];
      if (!item || !item.date || !item.record) continue;
      store.put({
        id: entryId(dirId, item.date),
        dirId: dirId,
        date: item.date,
        hash: item.hash || null,
        record: item.record,
        warnings: Array.isArray(item.warnings) ? item.warnings : [],
        size: item.size === undefined ? null : item.size,
        modified: item.modified === undefined ? null : item.modified,
        updatedAt: Date.now()
      });
    }
    await transactionDone(tx);
  }

  async function deleteMany(dirId, dates) {
    if (!dirId || !dates || !dates.length) return;
    var db = await openDb();
    var tx = db.transaction(DB_STORE, 'readwrite');
    var store = tx.objectStore(DB_STORE);
    for (var i = 0; i < dates.length; i += 1) {
      if (dates[i]) store.delete(entryId(dirId, dates[i]));
    }
    await transactionDone(tx);
  }

  TL.storage.reviewCache = {
    getRange: getRange,
    putMany: putMany,
    deleteMany: deleteMany
  };
})(typeof window !== 'undefined' ? window : globalThis);
