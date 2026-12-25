(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../util.js'), require('./common.js'));
  } else {
    root.TL = root.TL || {};
    root.TL.storage = root.TL.storage || {};
    root.TL.storage.wta = factory(root.TL.util, root.TL.storage.common);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U, Common) {
  'use strict';

  var LIST_CACHE_MS = 5000;

  function splitParent(relPath) {
    var parts = String(relPath || '')
      .split('/')
      .filter(function (part) { return part.length > 0; });
    if (!parts.length) return { parent: '', name: '' };
    var name = parts.pop();
    return { parent: parts.join('/'), name: name };
  }

  function classifyError(error) {
    var text = String(
      (error && error.name ? error.name : '') + ' ' +
      (error && error.error ? error.error : '') + ' ' +
      (error && error.code ? error.code : '') + ' ' +
      (error && error.message ? error.message : error || '')
    );
    if (/permission|denied|notallowed|security|no_grant|stale_grant|read_only|授权|权限|拒绝/i.test(text)) return 'permission';
    if (/not.?found|no such|不存在|找不到|enoent|missing/i.test(text)) return 'not-found';
    return 'io';
  }

  function classifyScanError(page) {
    var code = String((page && page.error) || (page && page.code) || '').toUpperCase();
    if (code === 'NOT_FOUND' || code === 'NOT_A_DIRECTORY') return 'not-found';
    if (code === 'STALE_GRANT') return 'stale';
    if (code === 'NO_GRANT' || code === 'PERMISSION_DENIED' || code === 'READ_ONLY' || code === 'CALLER_NOT_ALLOWED') return 'permission';
    if (code === 'DISABLED' || code === 'UNSUPPORTED') return 'unsupported';
    if (code === 'NOT_FOUND_FILE') return 'not-found';
    return 'io';
  }

  function normalizeSize(value) {
    if (value === undefined || value === null || value === '') return null;
    var num = Number(value);
    if (!isFinite(num) || num < 0) return null;
    return Math.round(num);
  }

  function normalizeModified(value) {
    if (value === undefined || value === null || value === '') return null;
    var num = Number(value);
    if (!isFinite(num) || num <= 0) return null;
    return Math.round(num < 1e12 ? num * 1000 : num);
  }

  function dateFromFileName(name) {
    var match = /^(\d{4}-\d{2}-\d{2})\.md$/.exec(String(name || ''));
    return match ? match[1] : null;
  }

  function errorMessage(error) {
    if (!error) return '目录操作失败';
    if (typeof error === 'string') return error;
    return error.message || '目录操作失败';
  }

  function encodeText(text) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(text));
    var encoded = unescape(encodeURIComponent(String(text)));
    var bytes = new Uint8Array(encoded.length);
    for (var i = 0; i < encoded.length; i += 1) bytes[i] = encoded.charCodeAt(i);
    return bytes;
  }

  function decodeText(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    var binary = '';
    for (var i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(binary));
  }

  function base64ToBytes(value) {
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function normalizeReadResult(result) {
    if (result === null || result === undefined) return null;
    if (result && typeof result === 'object' && result.ok === false) {
      throw new Error(result.error || result.message || '读取文件失败');
    }
    var data = result;
    if (result && typeof result === 'object' && !(result instanceof Uint8Array) && !(result instanceof ArrayBuffer) && !Array.isArray(result)) {
      if (result.data !== undefined) data = result.data;
      else if (result.text !== undefined) data = result.text;
      else if (result.base64 !== undefined) data = result.base64;
      else throw new Error('读取文件返回空数据');
    }
    if (data === null || data === undefined) throw new Error('读取文件返回空数据');
    if (typeof data === 'string') {
      if (result && typeof result === 'object' && result.base64 !== undefined) {
        try {
          return decodeText(base64ToBytes(data.replace(/\s/g, '')));
        } catch (error) {
          return data;
        }
      }
      return data;
    }
    if (data instanceof ArrayBuffer) return decodeText(new Uint8Array(data));
    if (data instanceof Uint8Array) return decodeText(data);
    if (Array.isArray(data)) return decodeText(new Uint8Array(data));
    return String(data);
  }

  function normalizeListResult(result) {
    if (result === null || result === undefined) return { ok: true, entries: [] };
    if (Array.isArray(result)) {
      return { ok: true, entries: normalizeEntries(result) };
    }
    if (typeof result === 'object' && result.ok === false) {
      return { ok: false, entries: [], message: result.error || result.message || '读取目录失败' };
    }
    var entries = result && result.entries !== undefined ? result.entries : result && result.data !== undefined ? result.data : [];
    if (!Array.isArray(entries)) entries = [];
    return { ok: true, entries: normalizeEntries(entries), truncated: !!(result && result.truncated) };
  }

  function normalizeEntries(entries) {
    var result = [];
    for (var i = 0; i < entries.length; i += 1) {
      var entry = entries[i];
      if (typeof entry === 'string') {
        result.push({ name: entry.replace(/\/+$/, ''), dir: /\/$/.test(entry) });
        continue;
      }
      if (!entry || typeof entry !== 'object') continue;
      var rawName = entry.name || entry.fileName || entry.displayName || entry.path || '';
      var name = String(rawName).replace(/\/+$/, '');
      var slash = name.lastIndexOf('/');
      if (slash !== -1) name = name.slice(slash + 1);
      var dir = !!(
        entry.isDirectory ||
        entry.directory ||
        entry.kind === 'directory' ||
        entry.type === 'directory' ||
        entry.isDir
      );
      if (name) {
        var normalized = { name: name, dir: dir };
        if (!dir) {
          var size = normalizeSize(entry.size !== undefined ? entry.size : entry.length);
          var modified = normalizeModified(entry.modified !== undefined ? entry.modified : entry.lastModified);
          if (size !== null) normalized.size = size;
          if (modified !== null) normalized.modified = modified;
        }
        result.push(normalized);
      }
    }
    return result;
  }

  function normalizeGrant(result) {
    if (result === true) return { granted: true, writable: true, name: '', grantId: '' };
    if (!result || typeof result !== 'object') return { granted: false, writable: false, name: '', grantId: '' };
    var granted = result.granted !== undefined ? !!result.granted : result.ok !== undefined ? !!result.ok : false;
    return {
      granted: granted,
      writable: result.writable !== false,
      name: result.name || result.directoryName || '',
      grantId: result.grantId ? String(result.grantId) : ''
    };
  }

  class WtaDirectoryStorage {
    constructor(options) {
      var opts = options || {};
      this.api = typeof window !== 'undefined' ? window.WtaDirectory : null;
      this.nativeBridge = typeof window !== 'undefined' ? window.NativeBridge : null;
      this.kind = 'wta';
      this.dirId = opts.dirId || null;
      this.dirName = opts.dirName || '';
      this.writable = opts.writable !== false;
      this.grantId = '';
      this.listCache = new Map();
      this.listInflight = new Map();
    }

    async directoryInfo() {
      var info = null;
      if (this.api && typeof this.api.info === 'function') {
        try {
          info = this.api.info();
        } catch (error) {
          info = null;
        }
      }
      if ((!info || typeof info !== 'object') && this.nativeBridge && typeof this.nativeBridge.directoryInfo === 'function') {
        try {
          var raw = await this.nativeBridge.directoryInfo();
          if (typeof raw === 'string') {
            try { raw = JSON.parse(raw); } catch (error) { raw = null; }
          }
          if (raw) info = raw;
        } catch (error) {
          info = null;
        }
      }
      if (info === true) return { granted: true, writable: true, name: this.dirName };
      if (!info || typeof info !== 'object') return null;
      var granted = info.granted !== undefined ? !!info.granted : !!info.ok;
      if (info.grantId) this.grantId = String(info.grantId);
      return {
        granted: granted,
        writable: info.writable !== false,
        name: info.name || this.dirName
      };
    }

    async probe() {
      var info = await this.directoryInfo();
      if (info) {
        if (info.name) this.dirName = info.name;
        this.writable = info.writable !== false;
        return {
          ok: true,
          granted: info.granted,
          writable: this.writable,
          name: this.dirName,
          needsPick: !info.granted
        };
      }
      if (this.api && typeof this.api.list === 'function') {
        try {
          var listing = normalizeListResult(await this.api.list(''));
          if (listing.ok) {
            return { ok: true, granted: true, writable: this.writable, name: this.dirName, needsPick: false };
          }
        } catch (error) {
          // 未授权时会在这里失败；返回需要选择文件夹。
        }
      }
      return { ok: true, granted: false, writable: this.writable, name: this.dirName, needsPick: true };
    }

    async pick() {
      if (!this.api || typeof this.api.pick !== 'function') {
        return { ok: false, code: 'unsupported', message: 'WebToApp 未启用 Folder 目录能力' };
      }
      try {
        var result = await this.api.pick();
        var grant = normalizeGrant(result);
        if (!grant.granted) {
          return { ok: false, cancelled: true, message: '未选择数据文件夹' };
        }
        if (grant.name) this.dirName = grant.name;
        if (grant.grantId) this.grantId = grant.grantId;
        this.writable = grant.writable !== false;
        this.listCache.clear();
        this.listInflight.clear();
        if (!this.grantId) {
          var info = await this.directoryInfo();
          if (info && !this.dirName && info.name) this.dirName = info.name;
        }
        return {
          ok: true,
          granted: true,
          writable: this.writable,
          name: this.dirName || '已选文件夹'
        };
      } catch (error) {
        return { ok: false, code: classifyError(error), message: errorMessage(error) };
      }
    }

    async ensurePermission(interactive) {
      var probe = await this.probe();
      if (probe.granted && probe.writable) {
        return { ok: true, granted: true, writable: true, name: probe.name };
      }
      if (probe.granted && !probe.writable) {
        return { ok: false, granted: true, writable: false, message: '数据文件夹没有写入权限，请重新选择' };
      }
      if (interactive) {
        var picked = await this.pick();
        return {
          ok: !!picked.ok,
          granted: !!picked.ok,
          writable: !!picked.ok && picked.writable !== false,
          permission: picked.ok ? 'granted' : 'denied',
          message: picked.message
        };
      }
      return { ok: false, granted: false, writable: false, message: '尚未授权数据文件夹' };
    }

    async listDir(relDir) {
      if (!this.api || typeof this.api.list !== 'function') {
        return { ok: false, code: 'unsupported', message: '目录列表接口不可用', entries: [] };
      }
      var key = String(relDir || '');
      var cached = this.listCache.get(key);
      if (cached && Date.now() - cached.time < LIST_CACHE_MS) return cached.value;
      var inflight = this.listInflight.get(key);
      if (inflight) return inflight;
      var promise = (async function (self) {
        try {
          var result = normalizeListResult(await self.api.list(key));
          var value;
          if (!result.ok) {
            value = {
              ok: false,
              code: classifyError(result.message),
              message: result.message || '读取目录失败',
              entries: []
            };
          } else {
            value = { ok: true, entries: result.entries, truncated: result.truncated };
          }
          self.listCache.set(key, { time: Date.now(), value: value });
          return value;
        } catch (error) {
          var code = classifyError(error);
          var failed = { ok: false, code: code, message: errorMessage(error), entries: [] };
          self.listCache.set(key, { time: Date.now(), value: failed });
          return failed;
        }
      })(this);
      this.listInflight.set(key, promise);
      try {
        return await promise;
      } finally {
        if (this.listInflight.get(key) === promise) this.listInflight.delete(key);
      }
    }

    async _readWithoutListing(relPath) {
      if (!this.api || typeof this.api.read !== 'function') {
        return { ok: false, exists: false, code: 'unsupported', message: '目录读取接口不可用' };
      }
      try {
        var text = normalizeReadResult(await this.api.read(relPath));
        if (text === null) return { ok: false, exists: false, code: 'io', message: '读取文件返回空数据' };
        return {
          ok: true,
          exists: true,
          text: text,
          hash: U.hashText(text),
          size: encodeText(text).length
        };
      } catch (error) {
        var code = classifyError(error);
        if (code === 'not-found') return { ok: true, exists: false, text: null };
        return { ok: false, exists: false, code: code, message: errorMessage(error) };
      }
    }

    async readOptional(relPath) {
      var parts = splitParent(relPath);
      var listing = await this.listDir(parts.parent);
      if (listing.ok) {
        var exists = false;
        for (var i = 0; i < listing.entries.length; i += 1) {
          if (listing.entries[i].name === parts.name) {
            exists = true;
            break;
          }
        }
        if (!exists) return { ok: true, exists: false, text: null };
      } else if (listing.code === 'not-found') {
        return { ok: true, exists: false, text: null };
      } else if (listing.code === 'permission') {
        return { ok: false, exists: false, code: 'permission', message: listing.message };
      }
      return this._readWithoutListing(relPath);
    }

    async _scanFolderWithMedia(relDir, year, month) {
      var media = typeof window !== 'undefined' ? window.WtaMedia : null;
      if (!media || typeof media.scan !== 'function') {
        return { ok: false, code: 'unsupported', message: '媒体目录扫描接口不可用' };
      }
      var entries = new Map();
      var after = 0;
      var retriedGrant = false;
      for (var pageIndex = 0; pageIndex < 100; pageIndex += 1) {
        var page;
        try {
          page = await media.scan('folder', {
            path: relDir,
            grantId: this.grantId || '',
            after: after,
            limit: 200
          });
        } catch (error) {
          return { ok: false, code: classifyError(error), message: errorMessage(error) };
        }
        if (!page || typeof page !== 'object') {
          return { ok: false, code: 'io', message: '扫描目录返回空结果' };
        }
        if (!page.ok) {
          var failure = classifyScanError(page);
          if (failure === 'stale' && !retriedGrant) {
            retriedGrant = true;
            await this.directoryInfo();
            pageIndex -= 1;
            continue;
          }
          if (failure === 'not-found') {
            return { ok: true, supported: true, entries: entries };
          }
          return {
            ok: false,
            code: failure === 'unsupported' ? 'unsupported' : failure,
            message: page.message || page.error || '扫描目录失败'
          };
        }
        if (page.grantId && !this.grantId) this.grantId = String(page.grantId);
        var list = Array.isArray(page.entries) ? page.entries : [];
        for (var i = 0; i < list.length; i += 1) {
          var entry = list[i];
          if (!entry || entry.directory) continue;
          var date = dateFromFileName(entry.name);
          if (!date || date.slice(0, 7) !== year + '-' + month) continue;
          entries.set(date, {
            date: date,
            name: String(entry.name || ''),
            size: normalizeSize(entry.size),
            modified: normalizeModified(entry.modified)
          });
        }
        if (!page.hasMore) break;
        var next = Number(page.nextAfter);
        if (!isFinite(next) || next <= after) break;
        after = next;
      }
      return { ok: true, supported: true, entries: entries };
    }

    async _scanMonthWithList(relDir, year, month) {
      var listing = await this.listDir(relDir);
      if (!listing.ok) {
        if (listing.code === 'not-found') {
          return { ok: true, supported: true, entries: new Map() };
        }
        if (listing.code === 'unsupported') {
          return { ok: true, supported: false, entries: new Map() };
        }
        return {
          ok: false,
          code: listing.code,
          message: listing.message || '读取目录失败',
          entries: new Map()
        };
      }
      var entries = new Map();
      for (var i = 0; i < listing.entries.length; i += 1) {
        var entry = listing.entries[i];
        if (!entry || entry.dir) continue;
        var date = dateFromFileName(entry.name);
        if (!date || date.slice(0, 7) !== year + '-' + month) continue;
        entries.set(date, {
          date: date,
          name: entry.name,
          size: entry.size === undefined ? null : entry.size,
          modified: entry.modified === undefined ? null : entry.modified
        });
      }
      return { ok: true, supported: true, entries: entries };
    }

    async scanMonth(dateIso) {
      var text = String(dateIso || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
        return { ok: false, code: 'bad-date', supported: true, message: '日期格式无效', entries: new Map() };
      }
      var year = text.slice(0, 4);
      var month = text.slice(5, 7);
      var relDir = year + '/' + month;
      var media = typeof window !== 'undefined' ? window.WtaMedia : null;
      if (media && typeof media.scan === 'function') {
        var scanned = await this._scanFolderWithMedia(relDir, year, month);
        if (scanned.ok) return scanned;
        if (scanned.code !== 'unsupported' && scanned.code !== 'io') return scanned;
      }
      return this._scanMonthWithList(relDir, year, month);
    }

    async write(relPath, text) {
      if (!this.api || typeof this.api.write !== 'function') {
        return { ok: false, code: 'unsupported', message: '目录写入接口不可用' };
      }
      var bytes = encodeText(text);
      try {
        var result = await this.api.write(relPath, bytes);
        if (result === false) {
          return { ok: false, code: 'io', message: '写入文件失败' };
        }
        if (result && typeof result === 'object' && (result.ok === false || result.success === false)) {
          return { ok: false, code: classifyError(result.error || result.message), message: result.error || result.message || '写入文件失败' };
        }
        var parts = splitParent(relPath);
        this.listCache.delete(parts.parent);
        var writtenSize = result && typeof result === 'object' && Number.isFinite(Number(result.size))
          ? Number(result.size)
          : bytes.length;
        return {
          ok: true,
          size: normalizeSize(writtenSize),
          modified: Math.floor(Date.now() / 1000) * 1000
        };
      } catch (error) {
        var code = classifyError(error);
        return {
          ok: false,
          code: code,
          message: code === 'not-found'
            ? '写入失败：目录不存在，且目录桥接未自动创建父目录'
            : errorMessage(error)
        };
      }
    }

    async readDate(dateIso) {
      return this.readOptional(Common.datePath(dateIso));
    }

    async readDateDirect(dateIso) {
      return this._readWithoutListing(Common.datePath(dateIso));
    }

    async writeDate(dateIso, text) {
      return this.write(Common.datePath(dateIso), text);
    }

    status() {
      return {
        kind: this.kind,
        name: this.dirName || 'Android 文件夹',
        dirId: this.dirId,
        ready: true,
        writable: this.writable
      };
    }
  }

  function createWtaStorage(options) {
    if (typeof window === 'undefined' || !window.WtaDirectory || typeof window.WtaDirectory.pick !== 'function') {
      return null;
    }
    return new WtaDirectoryStorage(options);
  }

  return {
    createWtaStorage: createWtaStorage
  };
});