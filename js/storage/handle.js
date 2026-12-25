(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../util.js'), require('./common.js'));
  } else {
    root.TL = root.TL || {};
    root.TL.storage = root.TL.storage || {};
    root.TL.storage.handle = factory(root.TL.util, root.TL.storage.common);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U, Common) {
  'use strict';

  var DB_NAME = 'timelog-db';
  var DB_STORE = 'kv';
  var FSA_HANDLE_KEY = 'fsaRoot';
  var dbPromise = null;

  function normalizeFsError(error) {
    var name = error && error.name ? error.name : '';
    var message = error && error.message ? error.message : '文件系统操作失败';
    if (name === 'NotFoundError') return { notFound: true, code: 'not-found', message: message };
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return { code: 'permission', message: '未获得数据文件夹的读写权限' };
    }
    if (name === 'TypeMismatchError') {
      return { code: 'type-mismatch', message: '目标路径的类型不匹配（同名目录或文件）' };
    }
    if (name === 'QuotaExceededError') {
      return { code: 'quota', message: '存储空间不足' };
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
      var request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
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
    });
    return dbPromise;
  }

  function idbGet(key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readonly');
        var request = tx.objectStore(DB_STORE).get(key);
        request.onsuccess = function () { resolve(request.result || null); };
        request.onerror = function () { reject(request.error || new Error('读取失败')); };
      });
    }).finally(function () {
      // close is optional; letting the connection be GC'd is acceptable.
    });
  }

  function idbSet(key, value) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(value, key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('写入失败')); };
        tx.onabort = function () { reject(tx.error || new Error('写入中止')); };
      });
    });
  }

  class HandleDirectoryStorage {
    constructor(rootHandle, options) {
      var opts = options || {};
      this.rootHandle = rootHandle;
      this.kind = opts.kind || 'fsa';
      this.dirId = opts.dirId || U.uuid();
      this.dirName = opts.dirName || (rootHandle && rootHandle.name) || '数据文件夹';
      this.persisted = opts.persisted;
    }

    async permissionState() {
      if (this.kind === 'opfs') return 'granted';
      if (!this.rootHandle || typeof this.rootHandle.queryPermission !== 'function') return 'granted';
      try {
        return await this.rootHandle.queryPermission({ mode: 'readwrite' });
      } catch (error) {
        return 'prompt';
      }
    }

    async ensurePermission(interactive) {
      if (this.kind === 'opfs') return { ok: true, granted: true, permission: 'granted' };
      var state = await this.permissionState();
      if (state === 'granted') return { ok: true, granted: true, permission: state };
      if (state === 'prompt' && interactive && this.rootHandle && typeof this.rootHandle.requestPermission === 'function') {
        try {
          state = await this.rootHandle.requestPermission({ mode: 'readwrite' });
        } catch (error) {
          return {
            ok: false,
            granted: false,
            permission: 'denied',
            message: normalizeFsError(error).message
          };
        }
      }
      return {
        ok: state === 'granted',
        granted: state === 'granted',
        permission: state,
        message: state === 'denied' ? '数据文件夹访问权限已被拒绝' : '需要重新授权数据文件夹'
      };
    }

    async _getDirectory(parts, create) {
      var current = this.rootHandle;
      for (var i = 0; i < parts.length; i += 1) {
        current = await current.getDirectoryHandle(parts[i], { create: !!create });
      }
      return current;
    }

    async readOptional(relPath) {
      var parts;
      try {
        parts = Common.splitPath(relPath);
      } catch (error) {
        return { ok: false, exists: false, code: 'bad-path', message: error.message };
      }
      if (!parts.length) return { ok: false, exists: false, code: 'bad-path', message: '文件路径为空' };
      var fileName = parts.pop();
      var parent;
      try {
        parent = await this._getDirectory(parts, false);
      } catch (error) {
        var normalizedParent = normalizeFsError(error);
        if (normalizedParent.notFound) return { ok: true, exists: false, text: null };
        return { ok: false, exists: false, code: normalizedParent.code, message: normalizedParent.message };
      }
      try {
        var fileHandle = await parent.getFileHandle(fileName, { create: false });
        var file = await fileHandle.getFile();
        var text = await file.text();
        return {
          ok: true,
          exists: true,
          text: text,
          hash: U.hashText(text),
          lastModified: file.lastModified,
          size: file.size
        };
      } catch (error) {
        var normalized = normalizeFsError(error);
        if (normalized.notFound) return { ok: true, exists: false, text: null };
        return { ok: false, exists: false, code: normalized.code, message: normalized.message };
      }
    }

    async write(relPath, text) {
      var parts;
      try {
        parts = Common.splitPath(relPath);
      } catch (error) {
        return { ok: false, code: 'bad-path', message: error.message };
      }
      if (!parts.length) return { ok: false, code: 'bad-path', message: '文件路径为空' };
      var fileName = parts.pop();
      try {
        var permission = await this.ensurePermission(true);
        if (!permission.ok) {
          return { ok: false, code: 'permission', message: permission.message || '未获得写入权限' };
        }
        var parent = await this._getDirectory(parts, true);
        var fileHandle = await parent.getFileHandle(fileName, { create: true });
        if (typeof fileHandle.createWritable !== 'function') {
          return { ok: false, code: 'unsupported', message: '当前环境不支持写入文件' };
        }
        var writable = await fileHandle.createWritable();
        await writable.write(String(text));
        await writable.close();
        var meta = null;
        try {
          if (typeof fileHandle.getFile === 'function') meta = await fileHandle.getFile();
        } catch (statError) {
          meta = null;
        }
        return {
          ok: true,
          size: meta ? meta.size : null,
          modified: meta && meta.lastModified ? meta.lastModified : null
        };
      } catch (error) {
        var normalized = normalizeFsError(error);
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
      var entries = new Map();
      var dir;
      try {
        var parent = await this._getDirectory([year], false);
        dir = await parent.getDirectoryHandle(month, { create: false });
      } catch (error) {
        var normalized = normalizeFsError(error);
        if (normalized.notFound) {
          return { ok: true, supported: true, entries: entries };
        }
        return { ok: false, code: normalized.code, message: normalized.message, entries: entries };
      }
      try {
        if (typeof dir.entries !== 'function') {
          return { ok: true, supported: false, entries: entries };
        }
        for await (var pair of dir.entries()) {
          var name = String(pair && pair[0] !== undefined ? pair[0] : (pair && pair[1] ? pair[1].name : ''));
          var handle = pair && pair[1];
          if (!handle || (handle.kind && handle.kind !== 'file')) continue;
          var match = /^(\d{4}-\d{2}-\d{2})\.md$/.exec(name);
          if (!match || match[1].slice(0, 7) !== year + '-' + month) continue;
          var size = null;
          var modified = null;
          if (typeof handle.getFile === 'function') {
            try {
              var file = await handle.getFile();
              size = Number.isFinite(Number(file.size)) ? Number(file.size) : null;
              modified = file.lastModified ? Number(file.lastModified) : null;
            } catch (statError) {
              size = null;
              modified = null;
            }
          }
          entries.set(match[1], { date: match[1], name: name, size: size, modified: modified });
        }
        return { ok: true, supported: true, entries: entries };
      } catch (error) {
        var scanError = normalizeFsError(error);
        return { ok: false, code: scanError.code, message: scanError.message, entries: entries };
      }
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

  async function restoreFsaStorage() {
    if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') {
      return { ok: false, code: 'unsupported', message: '当前浏览器不支持文件夹授权' };
    }
    var record = null;
    var idbError = null;
    try {
      record = await idbGet(FSA_HANDLE_KEY);
    } catch (error) {
      idbError = error;
    }
    if (!record || !record.handle) {
      return { ok: true, adapter: null, needsPick: true, idbError: idbError };
    }
    var adapter = new HandleDirectoryStorage(record.handle, {
      kind: 'fsa',
      dirId: record.dirId || U.uuid()
    });
    var permission = await adapter.ensurePermission(false);
    return {
      ok: true,
      adapter: adapter,
      needsPick: false,
      permission: permission.permission,
      granted: permission.granted,
      idbError: idbError
    };
  }

  async function pickFsaStorage(previousAdapter) {
    if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') {
      return { ok: false, code: 'unsupported', message: '当前浏览器不支持文件夹授权' };
    }
    var handle;
    try {
      handle = await window.showDirectoryPicker({
        id: 'timelog-data',
        mode: 'readwrite',
        startIn: 'documents'
      });
    } catch (error) {
      if (error && error.name === 'AbortError') {
        return { ok: false, cancelled: true, message: '已取消选择文件夹' };
      }
      return { ok: false, code: 'permission', message: error && error.message ? error.message : '无法选择文件夹' };
    }

    var previousRecord = null;
    try {
      previousRecord = await idbGet(FSA_HANDLE_KEY);
    } catch (error) {
      previousRecord = null;
    }

    var dirId = U.uuid();
    var same = false;
    try {
      if (previousAdapter && previousAdapter.rootHandle && typeof handle.isSameEntry === 'function') {
        same = await handle.isSameEntry(previousAdapter.rootHandle);
        if (same) dirId = previousAdapter.dirId;
      } else if (previousRecord && previousRecord.handle && typeof handle.isSameEntry === 'function') {
        same = await handle.isSameEntry(previousRecord.handle);
        if (same) dirId = previousRecord.dirId || dirId;
      }
    } catch (error) {
      same = false;
    }

    var idbError = null;
    try {
      await idbSet(FSA_HANDLE_KEY, { handle: handle, dirId: dirId });
    } catch (error) {
      idbError = error;
    }

    var adapter = new HandleDirectoryStorage(handle, { kind: 'fsa', dirId: dirId });
    return {
      ok: true,
      adapter: adapter,
      dirId: dirId,
      name: handle.name || '数据文件夹',
      idbError: idbError,
      warning: idbError ? '无法记住文件夹授权，下次打开需要重新选择' : ''
    };
  }

  async function createOpfsStorage() {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage ||
      typeof navigator.storage.getDirectory !== 'function'
    ) {
      return { ok: false, code: 'unsupported', message: '当前浏览器不支持内部存储' };
    }
    try {
      var root = await navigator.storage.getDirectory();
      var dataRoot = await root.getDirectoryHandle('timelog-data', { create: true });
      var persisted = false;
      if (typeof navigator.storage.persist === 'function') {
        try {
          persisted = await navigator.storage.persist();
        } catch (error) {
          persisted = false;
        }
      } else if (typeof navigator.storage.persisted === 'function') {
        try {
          persisted = await navigator.storage.persisted();
        } catch (error) {
          persisted = false;
        }
      }
      var adapter = new HandleDirectoryStorage(dataRoot, {
        kind: 'opfs',
        dirId: 'opfs',
        dirName: '应用内部存储（OPFS）',
        persisted: persisted
      });
      return { ok: true, adapter: adapter, persisted: persisted };
    } catch (error) {
      return { ok: false, code: 'opfs', message: error && error.message ? error.message : '无法打开浏览器内部存储' };
    }
  }

  return {
    restoreFsaStorage: restoreFsaStorage,
    pickFsaStorage: pickFsaStorage,
    createOpfsStorage: createOpfsStorage
  };
});