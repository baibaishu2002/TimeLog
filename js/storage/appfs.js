(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../util.js'), require('./common.js'));
  } else {
    root.TL = root.TL || {};
    root.TL.storage = root.TL.storage || {};
    root.TL.storage.appfs = factory(root.TL.util, root.TL.storage.common);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U, Common) {
  'use strict';

  var DB_NAME = 'timelog-appfs';
  var DB_VERSION = 1;
  var DB_STORE = 'files';
  var LS_PREFIX = 'timelog.appfile.';
  var dbPromise = null;

  function splitPath(relPath) {
    var parts = Common.splitPath(relPath);
    if (!parts.length) throw new Error('文件路径为空');
    return parts;
  }

  function normalizeError(error) {
    var name = error && error.name ? error.name : '';
    var message = error && error.message ? error.message : '内部存储操作失败';
    if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') {
      return { code: 'quota', message: '应用内部存储空间不足' };
    }
    if (name === 'SecurityError' || name === 'NotAllowedError') {
      return { code: 'permission', message: '应用内部存储不可用或已被禁用' };
    }
    return { code: 'io', message: message };
  }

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
          db.createObjectStore(DB_STORE, { keyPath: 'path' });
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

  class IndexedDbFileStorage {
    constructor(options) {
      var opts = options || {};
      this.kind = 'idb';
      this.dirId = opts.dirId || 'idb';
      this.dirName = opts.dirName || '应用内部存储';
      this.persisted = opts.persisted;
    }

    async probe() {
      await openDb();
      return { ok: true };
    }

    async readOptional(relPath) {
      var parts;
      try {
        parts = splitPath(relPath);
      } catch (error) {
        return { ok: false, exists: false, code: 'bad-path', message: error.message };
      }
      try {
        var db = await openDb();
        var tx = db.transaction(DB_STORE, 'readonly');
        var record = await requestResult(tx.objectStore(DB_STORE).get(parts.join('/')));
        if (!record) return { ok: true, exists: false, text: null };
        var text = record.text === undefined || record.text === null ? '' : String(record.text);
        return {
          ok: true,
          exists: true,
          text: text,
          hash: U.hashText(text),
          lastModified: Number(record.lastModified) || 0,
          size: Number(record.size) || text.length
        };
      } catch (error) {
        var normalized = normalizeError(error);
        return { ok: false, exists: false, code: normalized.code, message: normalized.message };
      }
    }

    async write(relPath, text) {
      var parts;
      try {
        parts = splitPath(relPath);
      } catch (error) {
        return { ok: false, code: 'bad-path', message: error.message };
      }
      try {
        var db = await openDb();
        var tx = db.transaction(DB_STORE, 'readwrite');
        var value = String(text);
        var now = Date.now();
        tx.objectStore(DB_STORE).put({
          path: parts.join('/'),
          text: value,
          lastModified: now,
          size: value.length
        });
        await transactionDone(tx);
        return { ok: true, size: value.length, modified: now };
      } catch (error) {
        var normalized = normalizeError(error);
        return { ok: false, code: normalized.code, message: normalized.message };
      }
    }

    async scanMonth(dateIso) {
      var text = String(dateIso || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
        return { ok: false, code: 'bad-date', supported: true, message: '日期格式无效', entries: new Map() };
      }
      var year = text.slice(0, 4);
      var month = text.slice(5, 7);
      var prefix = year + '/' + month + '/';
      var entries = new Map();
      try {
        var db = await openDb();
        var tx = db.transaction(DB_STORE, 'readonly');
        var records = await requestResult(tx.objectStore(DB_STORE).getAll());
        for (var i = 0; i < records.length; i += 1) {
          var record = records[i];
          if (!record || typeof record.path !== 'string' || record.path.indexOf(prefix) !== 0) continue;
          var name = record.path.slice(prefix.length);
          var match = /^(\d{4}-\d{2}-\d{2})\.md$/.exec(name);
          if (!match || match[1].slice(0, 7) !== year + '-' + month) continue;
          var content = record.text === undefined || record.text === null ? '' : String(record.text);
          entries.set(match[1], {
            date: match[1],
            name: name,
            size: Number.isFinite(Number(record.size)) && Number(record.size) >= 0 ? Number(record.size) : content.length,
            modified: record.lastModified ? Number(record.lastModified) : null
          });
        }
        return { ok: true, supported: true, entries: entries };
      } catch (error) {
        var normalized = normalizeError(error);
        return { ok: false, code: normalized.code, message: normalized.message, entries: entries };
      }
    }

    async ensurePermission() {
      return { ok: true, granted: true, permission: 'granted' };
    }

    async requestPersist() {
      try {
        if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
          this.persisted = await navigator.storage.persist();
        }
      } catch (error) {
        this.persisted = false;
      }
      return this.persisted;
    }

    async readDate(dateIso) {
      return this.readOptional(Common.datePath(dateIso));
    }

    async writeDate(dateIso, text) {
      return this.write(Common.datePath(dateIso), text);
    }

    status() {
      return {
        kind: this.kind,
        name: this.dirName,
        dirId: this.dirId,
        ready: true,
        writable: true,
        persisted: this.persisted
      };
    }
  }

  class LocalStorageFileStorage {
    constructor(options) {
      var opts = options || {};
      this.kind = 'local';
      this.dirId = opts.dirId || 'local-files';
      this.dirName = '应用内部存储（localStorage）';
      this.persisted = true;
    }

    available() {
      try {
        var key = LS_PREFIX + '__probe__';
        window.localStorage.setItem(key, '1');
        window.localStorage.removeItem(key);
        return true;
      } catch (error) {
        return false;
      }
    }

    keyFor(relPath) {
      return LS_PREFIX + splitPath(relPath).join('/');
    }

    async probe() {
      if (!this.available()) throw new Error('localStorage 不可用');
      return { ok: true };
    }

    async readOptional(relPath) {
      try {
        var key = this.keyFor(relPath);
        var text = window.localStorage.getItem(key);
        if (text === null) return { ok: true, exists: false, text: null };
        return {
          ok: true,
          exists: true,
          text: text,
          hash: U.hashText(text),
          lastModified: 0,
          size: text.length
        };
      } catch (error) {
        var normalized = normalizeError(error);
        return { ok: false, exists: false, code: normalized.code, message: normalized.message };
      }
    }

    async write(relPath, text) {
      try {
        var key = this.keyFor(relPath);
        var value = String(text);
        window.localStorage.setItem(key, value);
        return { ok: true, size: value.length, modified: null };
      } catch (error) {
        var normalized = normalizeError(error);
        return { ok: false, code: normalized.code, message: normalized.message };
      }
    }

    async scanMonth(dateIso) {
      var text = String(dateIso || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
        return { ok: false, code: 'bad-date', supported: true, message: '日期格式无效', entries: new Map() };
      }
      var year = text.slice(0, 4);
      var month = text.slice(5, 7);
      var prefix = LS_PREFIX + year + '/' + month + '/';
      var entries = new Map();
      try {
        for (var i = 0; i < window.localStorage.length; i += 1) {
          var key = window.localStorage.key(i);
          if (!key || key.indexOf(prefix) !== 0) continue;
          var name = key.slice(prefix.length);
          var match = /^(\d{4}-\d{2}-\d{2})\.md$/.exec(name);
          if (!match || match[1].slice(0, 7) !== year + '-' + month) continue;
          var content = window.localStorage.getItem(key);
          entries.set(match[1], {
            date: match[1],
            name: name,
            size: content === null ? null : content.length,
            modified: null
          });
        }
        return { ok: true, supported: true, entries: entries };
      } catch (error) {
        var normalized = normalizeError(error);
        return { ok: false, code: normalized.code, message: normalized.message, entries: entries };
      }
    }

    async ensurePermission() {
      return { ok: true, granted: true, permission: 'granted' };
    }

    async requestPersist() {
      try {
        if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
          this.persisted = await navigator.storage.persist();
        }
      } catch (error) {
        this.persisted = true;
      }
      return this.persisted;
    }

    async readDate(dateIso) {
      return this.readOptional(Common.datePath(dateIso));
    }

    async writeDate(dateIso, text) {
      return this.write(Common.datePath(dateIso), text);
    }

    status() {
      return {
        kind: this.kind,
        name: this.dirName,
        dirId: this.dirId,
        ready: true,
        writable: true,
        persisted: this.persisted
      };
    }
  }

  async function createAppFileStorage(options) {
    var opts = options || {};
    var errors = [];
    if (typeof indexedDB !== 'undefined') {
      try {
        var indexed = new IndexedDbFileStorage(opts);
        await Promise.race([
          indexed.probe(),
          new Promise(function (_, reject) {
            setTimeout(function () { reject(new Error('IndexedDB 启动超时')); }, 1600);
          })
        ]);
        var persisted = await indexed.requestPersist();
        indexed.persisted = persisted;
        return { ok: true, adapter: indexed, engine: 'idb', persisted: persisted };
      } catch (error) {
        errors.push(error && error.message ? error.message : 'IndexedDB 不可用');
      }
    }
    try {
      var local = new LocalStorageFileStorage(opts);
      await local.probe();
      await local.requestPersist();
      return { ok: true, adapter: local, engine: 'local', persisted: local.persisted };
    } catch (error) {
      errors.push(error && error.message ? error.message : 'localStorage 不可用');
    }
    return { ok: false, message: errors.join('；') || '应用内部存储不可用' };
  }

  return {
    createAppFileStorage: createAppFileStorage
  };
});