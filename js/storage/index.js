(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  var U = TL.util;
  var Store = TL.store;
  var H = TL.storage && TL.storage.handle;
  var W = TL.storage && TL.storage.wta;
  var A = TL.storage && TL.storage.appfs;

  function isAndroid() {
    return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
  }

  var UNSELECTED_FSA = 'unselected-fsa';
  var UNSELECTED_WTA = 'unselected-wta';
  var UNSELECTED_NONE = 'unselected-none';

  var state = {
    backend: null,
    backendLabel: '未连接',
    adapter: null,
    dirId: null,
    dirName: '',
    ready: false,
    writable: false,
    needsPick: false,
    needsPermission: false,
    permission: 'none',
    persisted: null,
    warning: '',
    error: '',
    initialized: false
  };

  function isUnselected(dirId) {
    return !!dirId && String(dirId).indexOf('unselected-') === 0;
  }

  function labelFor(backend) {
    if (backend === 'wta') return 'Android 文件夹';
    if (backend === 'fsa') return '电脑文件夹';
    if (backend === 'opfs') return '应用内部存储（OPFS）';
    if (backend === 'idb') return '应用内部存储（IndexedDB）';
    if (backend === 'local') return '应用内部存储（localStorage）';
    return '未连接';
  }

  function copyState() {
    return {
      backend: state.backend,
      backendLabel: state.backendLabel,
      dirId: state.dirId,
      dirName: state.dirName,
      ready: state.ready,
      writable: state.writable,
      needsPick: state.needsPick,
      needsPermission: state.needsPermission,
      permission: state.permission,
      persisted: state.persisted,
      warning: state.warning,
      error: state.error,
      initialized: state.initialized,
      bridgeAvailable: !!(root.WtaDirectory && typeof root.WtaDirectory.pick === 'function'),
      directoryApiAvailable: typeof root.showDirectoryPicker === 'function',
      opfsAvailable: !!(root.navigator && root.navigator.storage && typeof root.navigator.storage.getDirectory === 'function'),
      isAndroid: isAndroid(),
      adapterKind: state.adapter ? state.adapter.kind : null
    };
  }

  function reset(backend, dirId, dirName) {
    state.backend = backend || null;
    state.backendLabel = labelFor(backend);
    state.adapter = null;
    state.dirId = dirId || null;
    state.dirName = dirName || '';
    state.ready = false;
    state.writable = false;
    state.needsPick = false;
    state.needsPermission = false;
    state.permission = 'none';
    state.persisted = null;
    state.warning = '';
    state.error = '';
  }

  async function init() {
    reset(null, null, '');
    state.initialized = false;

    if (W && typeof root.WtaDirectory !== 'undefined' && root.WtaDirectory && typeof root.WtaDirectory.pick === 'function') {
      var savedWta = Store.loadWtaDir();
      var wtaAdapter = W.createWtaStorage({
        dirId: savedWta ? savedWta.dirId : null,
        dirName: savedWta ? savedWta.name : '',
        writable: true
      });
      if (wtaAdapter) {
        state.backend = 'wta';
        state.backendLabel = labelFor('wta');
        state.adapter = wtaAdapter;
        var probe = await wtaAdapter.probe();
        if (probe.granted) {
          var name = probe.name || (savedWta && savedWta.name) || 'Android 文件夹';
          var dirId = savedWta ? savedWta.dirId : U.uuid();
          wtaAdapter.dirId = dirId;
          wtaAdapter.dirName = name;
          wtaAdapter.writable = probe.writable !== false;
          Store.saveWtaDir({ dirId: dirId, name: name });
          state.dirId = dirId;
          state.dirName = name;
          state.ready = true;
          state.writable = probe.writable !== false;
          state.permission = probe.writable === false ? 'readonly' : 'granted';
          state.needsPick = probe.writable === false;
          state.warning = probe.writable === false ? '数据文件夹没有写入权限，请重新选择文件夹' : '';
        } else {
          state.dirId = savedWta ? savedWta.dirId : UNSELECTED_WTA;
          state.dirName = savedWta ? savedWta.name : '';
          state.ready = false;
          state.writable = false;
          state.needsPick = true;
          state.permission = 'prompt';
          wtaAdapter.dirId = state.dirId;
          wtaAdapter.dirName = state.dirName;
        }
        state.initialized = true;
        return copyState();
      }
    }

    if (!isAndroid() && H && typeof root.showDirectoryPicker === 'function') {
      state.backend = 'fsa';
      state.backendLabel = labelFor('fsa');
      var restored = await H.restoreFsaStorage();
      if (restored.ok && restored.adapter) {
        state.adapter = restored.adapter;
        state.dirId = restored.adapter.dirId;
        state.dirName = restored.adapter.dirName;
        state.permission = restored.permission || 'prompt';
        if (restored.granted) {
          state.ready = true;
          state.writable = true;
          state.needsPick = false;
          state.needsPermission = false;
        } else if (restored.permission === 'prompt') {
          state.ready = false;
          state.writable = false;
          state.needsPermission = true;
        } else {
          state.ready = false;
          state.writable = false;
          state.needsPick = true;
        }
        if (restored.idbError) state.warning = '无法从浏览器记忆文件夹授权，可能需要重新选择';
      } else {
        state.dirId = UNSELECTED_FSA;
        state.dirName = '';
        state.needsPick = true;
        state.permission = 'none';
        if (restored && restored.idbError) state.warning = '浏览器无法保存文件夹授权，关闭后需要重新选择';
      }
      state.initialized = true;
      return copyState();
    }

    var opfsError = '';
    if (H && root.navigator && root.navigator.storage && typeof root.navigator.storage.getDirectory === 'function') {
      var created = await H.createOpfsStorage();
      if (created.ok && created.adapter) {
        state.backend = 'opfs';
        state.backendLabel = labelFor('opfs');
        state.adapter = created.adapter;
        state.dirId = 'opfs';
        state.dirName = '应用内部存储（OPFS）';
        state.ready = true;
        state.writable = true;
        state.permission = 'granted';
        state.persisted = !!created.persisted;
        state.warning = '数据保存在当前应用内部，清理站点数据或卸载应用会丢失；与电脑/Android 文件夹不互通。';
        state.initialized = true;
        return copyState();
      }
      opfsError = created.message || '应用内部 OPFS 不可用';
    }

    var appError = '';
    if (A) {
      var appCreated = await A.createAppFileStorage({ dirId: 'app-internal' });
      if (appCreated.ok && appCreated.adapter) {
        var appAdapter = appCreated.adapter;
        var backend = appAdapter.kind === 'local' ? 'local' : 'idb';
        var dirId = backend === 'idb' ? 'idb' : 'local';
        var dirName = backend === 'idb' ? '应用内部存储（IndexedDB）' : '应用内部存储（localStorage）';
        appAdapter.dirId = dirId;
        appAdapter.dirName = dirName;
        state.backend = backend;
        state.backendLabel = labelFor(backend);
        state.adapter = appAdapter;
        state.dirId = dirId;
        state.dirName = dirName;
        state.ready = true;
        state.writable = true;
        state.permission = 'granted';
        state.persisted = !!appCreated.persisted;
        state.warning = backend === 'idb'
          ? '当前版本没有用户文件夹目录桥接，数据保存在应用内部 IndexedDB；文件管理器不可见，清理应用数据或卸载会丢失。'
          : '当前版本没有用户文件夹目录桥接，数据保存在应用内部 localStorage；文件管理器不可见，清理应用数据或卸载会丢失，容量有限。';
        state.initialized = true;
        return copyState();
      }
      appError = appCreated.message || '';
    }

    state.dirId = UNSELECTED_NONE;
    state.error = [opfsError, appError].filter(Boolean).join('；') ||
      '当前环境不支持文件夹授权或内部存储。请使用 Chrome/Edge，或使用支持 SAF/Folder 的 Android 打包方式。';
    state.initialized = true;
    return copyState();
  }

  async function pickDirectory() {
    if (state.backend === 'opfs' || state.backend === 'idb' || state.backend === 'local') {
      return { ok: false, message: '当前使用应用内部存储，不能选择系统文件夹。要写入用户可见文件夹，需要打包层提供 SAF/Folder 目录桥接。' };
    }
    if (state.backend === 'wta') {
      if (!state.adapter) return { ok: false, message: '目录桥接未初始化' };
      var previous = state.dirId;
      var result = await state.adapter.pick();
      if (!result.ok) return result;
      var saved = Store.loadWtaDir();
      var name = result.name || state.dirName || 'Android 文件夹';
      var dirId;
      if (previous && !isUnselected(previous) && state.dirName === name) {
        dirId = previous;
      } else if (saved && saved.name === name) {
        dirId = saved.dirId;
      } else {
        dirId = U.uuid();
      }
      state.adapter.dirId = dirId;
      state.adapter.dirName = name;
      state.adapter.writable = result.writable !== false;
      Store.saveWtaDir({ dirId: dirId, name: name });
      state.dirId = dirId;
      state.dirName = name;
      state.ready = true;
      state.writable = result.writable !== false;
      state.permission = state.writable ? 'granted' : 'readonly';
      state.needsPick = !state.writable;
      state.error = '';
      var migrated = 0;
      if (isUnselected(previous) && previous !== dirId) {
        migrated = Store.moveDrafts(previous, dirId);
      }
      return {
        ok: true,
        dirId: dirId,
        name: name,
        writable: state.writable,
        migrated: migrated,
        message: state.writable ? '' : '文件夹为只读授权，请重新选择可写文件夹'
      };
    }
    if (state.backend === 'fsa') {
      var previousFsa = state.dirId;
      var picked = await H.pickFsaStorage(state.adapter);
      if (!picked.ok) return picked;
      var newDirId = picked.dirId;
      state.adapter = picked.adapter;
      state.dirId = newDirId;
      state.dirName = picked.name || '数据文件夹';
      state.ready = true;
      state.writable = true;
      state.permission = 'granted';
      state.needsPick = false;
      state.needsPermission = false;
      state.error = '';
      if (picked.warning) state.warning = picked.warning;
      var migratedFsa = 0;
      if (isUnselected(previousFsa) && previousFsa !== newDirId) {
        migratedFsa = Store.moveDrafts(previousFsa, newDirId);
      }
      return {
        ok: true,
        dirId: newDirId,
        name: state.dirName,
        migrated: migratedFsa
      };
    }
    return { ok: false, message: '当前环境不支持选择文件夹' };
  }

  async function ensureReady(options) {
    var interactive = !!(options && options.interactive);
    if (state.ready && state.writable) return { ok: true };
    if (state.backend === 'opfs' || state.backend === 'idb' || state.backend === 'local') {
      return state.ready
        ? { ok: true }
        : { ok: false, code: 'storage', message: state.error || '应用内部存储不可用' };
    }
    if (state.backend === 'wta') {
      if (state.ready && state.writable) return { ok: true };
      if (interactive) return pickDirectory();
      if (state.ready && !state.writable) return { ok: false, code: 'readonly', message: '数据文件夹没有写入权限，请重新选择' };
      return { ok: false, code: 'not-ready', message: '尚未授权数据文件夹' };
    }
    if (state.backend === 'fsa') {
      if (state.needsPick && interactive) {
        return pickDirectory();
      }
      if (state.adapter) {
        var permission = await state.adapter.ensurePermission(interactive);
        if (!permission.ok) {
          state.ready = false;
          state.writable = false;
          state.permission = permission.permission || 'prompt';
          state.needsPermission = state.permission === 'prompt';
          state.needsPick = state.permission === 'denied';
          return { ok: false, code: 'permission', message: permission.message || '未获得文件夹读写权限' };
        }
        state.ready = true;
        state.writable = true;
        state.permission = 'granted';
        state.needsPermission = false;
        state.needsPick = false;
        state.error = '';
        return { ok: true };
      }
      if (interactive) return pickDirectory();
      return { ok: false, code: 'not-ready', message: '请选择数据文件夹' };
    }
    return { ok: false, code: 'unsupported', message: state.error || '存储不可用' };
  }

  async function readDate(dateIso) {
    if (!state.ready || !state.adapter) {
      return {
        ok: false,
        exists: false,
        code: 'not-ready',
        message: state.error || (state.needsPermission ? '需要重新授权数据文件夹' : '尚未选择数据文件夹')
      };
    }
    return state.adapter.readDate(dateIso);
  }

  async function readDateDirect(dateIso) {
    if (!state.ready || !state.adapter) {
      return {
        ok: false,
        exists: false,
        code: 'not-ready',
        message: state.error || (state.needsPermission ? '需要重新授权数据文件夹' : '尚未选择数据文件夹')
      };
    }
    if (typeof state.adapter.readDateDirect === 'function') {
      return state.adapter.readDateDirect(dateIso);
    }
    return state.adapter.readDate(dateIso);
  }

  async function scanMonth(dateIso) {
    if (!state.ready || !state.adapter) {
      return {
        ok: false,
        supported: true,
        code: 'not-ready',
        message: state.error || (state.needsPermission ? '需要重新授权数据文件夹' : '尚未选择数据文件夹'),
        entries: new Map()
      };
    }
    if (typeof state.adapter.scanMonth !== 'function') {
      return { ok: true, supported: false, entries: new Map() };
    }
    try {
      var result = await state.adapter.scanMonth(dateIso);
      if (!result || typeof result !== 'object') {
        return { ok: true, supported: false, entries: new Map() };
      }
      if (!(result.entries instanceof Map)) {
        result.entries = new Map();
      }
      return result;
    } catch (error) {
      return {
        ok: false,
        supported: true,
        code: 'io',
        message: error && error.message ? error.message : '扫描目录失败',
        entries: new Map()
      };
    }
  }

  async function writeDate(dateIso, text) {
    if (!state.ready || !state.adapter) {
      return {
        ok: false,
        code: 'not-ready',
        message: state.error || (state.needsPermission ? '需要重新授权数据文件夹' : '尚未选择数据文件夹')
      };
    }
    if (!state.writable) {
      return {
        ok: false,
        code: 'readonly',
        message: '数据文件夹没有写入权限，请重新选择可写文件夹'
      };
    }
    return state.adapter.writeDate(dateIso, text);
  }

  TL.storage.init = init;
  TL.storage.pickDirectory = pickDirectory;
  TL.storage.ensureReady = ensureReady;
  TL.storage.readDate = readDate;
  TL.storage.readDateDirect = readDateDirect;
  TL.storage.scanMonth = scanMonth;
  TL.storage.writeDate = writeDate;
  TL.storage.getStatus = copyState;
})(typeof window !== 'undefined' ? window : globalThis);