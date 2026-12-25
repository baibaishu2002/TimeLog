(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../util.js'));
  } else {
    root.TL = root.TL || {};
    root.TL.storage = root.TL.storage || {};
    root.TL.storage.wta = factory(root.TL.util);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U) {
  'use strict';

  var LIST_CACHE_MS = 5000;

  function datePath(dateIso) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateIso || ''));
    if (!match) throw new Error('非法日期');
    return match[1] + '/' + match[2] + '/' + dateIso + '.md';
  }

  function splitParent(relPath) {
    var parts = String(relPath || '')
      .split('/')
      .filter(function (part) { return part.length > 0; });
    if (!parts.length) return { parent: '', name: '' };
    var name = parts.pop();
    return { parent: parts.join('/'), name: name };
  }

  function classifyError(error) {
    var text = String((error && error.name ? error.name : '') + ' ' + (error && error.message ? error.message : error || ''));
    if (/permission|denied|notallowed|security|授权|权限|拒绝/i.test(text)) return 'permission';
    if (/not.?found|no such|不存在|找不到|enoent|missing/i.test(text)) return 'not-found';
    return 'io';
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
      if (name) result.push({ name: name, dir: dir });
    }
    return result;
  }

  function normalizeGrant(result) {
    if (result === true) return { granted: true, writable: true, name: '' };
    if (!result || typeof result !== 'object') return { granted: false, writable: false, name: '' };
    var granted = result.granted !== undefined ? !!result.granted : result.ok !== undefined ? !!result.ok : false;
    return {
      granted: granted,
      writable: result.writable !== false,
      name: result.name || result.directoryName || ''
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
      this.listCache = new Map();
    }

    isAvailable() {
      return !!this.api && typeof this.api.pick === 'function';
    }

    async directoryInfo() {
      if (!this.nativeBridge || typeof this.nativeBridge.directoryInfo !== 'function') return null;
      try {
        var info = await this.nativeBridge.directoryInfo();
        if (info === true) return { granted: true, writable: true, name: this.dirName };
        if (!info || typeof info !== 'object') return null;
        return {
          granted: info.granted !== undefined ? !!info.granted : !!info.ok,
          writable: info.writable !== false,
          name: info.name || this.dirName
        };
      } catch (error) {
        return null;
      }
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
        this.writable = grant.writable !== false;
        this.listCache.clear();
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
      try {
        var result = normalizeListResult(await this.api.list(key));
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
        this.listCache.set(key, { time: Date.now(), value: value });
        return value;
      } catch (error) {
        var code = classifyError(error);
        var failed = { ok: false, code: code, message: errorMessage(error), entries: [] };
        this.listCache.set(key, { time: Date.now(), value: failed });
        return failed;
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

      if (!this.api || typeof this.api.read !== 'function') {
        return { ok: false, exists: false, code: 'unsupported', message: '目录读取接口不可用' };
      }
      try {
        var text = normalizeReadResult(await this.api.read(relPath));
        if (text === null) return { ok: false, exists: false, code: 'io', message: '读取文件返回空数据' };
        return { ok: true, exists: true, text: text, hash: U.hashText(text), size: text.length };
      } catch (error) {
        var code = classifyError(error);
        if (code === 'not-found') return { ok: true, exists: false, text: null };
        return { ok: false, exists: false, code: code, message: errorMessage(error) };
      }
    }

    async write(relPath, text) {
      if (!this.api || typeof this.api.write !== 'function') {
        return { ok: false, code: 'unsupported', message: '目录写入接口不可用' };
      }
      try {
        var result = await this.api.write(relPath, encodeText(text));
        if (result === false) {
          return { ok: false, code: 'io', message: '写入文件失败' };
        }
        if (result && typeof result === 'object' && (result.ok === false || result.success === false)) {
          return { ok: false, code: classifyError(result.error || result.message), message: result.error || result.message || '写入文件失败' };
        }
        var parts = splitParent(relPath);
        this.listCache.delete(parts.parent);
        return { ok: true };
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
      return this.readOptional(datePath(dateIso));
    }

    async writeDate(dateIso, text) {
      return this.write(datePath(dateIso), text);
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
    WtaDirectoryStorage: WtaDirectoryStorage,
    createWtaStorage: createWtaStorage,
    datePath: datePath,
    normalizeListResult: normalizeListResult,
    normalizeGrant: normalizeGrant,
    classifyError: classifyError
  };
});