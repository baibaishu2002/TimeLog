(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./util.js'));
  } else {
    root.TL = root.TL || {};
    root.TL.store = factory(root.TL.util);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U) {
  'use strict';

  var SETTINGS_KEY = 'timelog.settings.v1';
  var TIMER_KEY = 'timelog.timer.v1';
  var UID_KEY = 'timelog.lastUid.v1';
  var WTA_DIR_KEY = 'timelog.wtaDir.v1';
  var RECORD_SORT_KEY = 'timelog.recordSort.v1';
  var DRAFT_PREFIX = 'timelog.draft.';
  var RECORD_SORTS = ['time-asc', 'time-desc', 'category-asc', 'category-desc'];

  var CATEGORY_PALETTE = [
    '#2f9e8f',
    '#3b82f6',
    '#f59e0b',
    '#8b5cf6',
    '#ec4899',
    '#14b8a6',
    '#ef4444',
    '#64748b'
  ];

  var DEFAULT_CATEGORIES = [
    { id: 'cat-study', name: '学习', color: '#2f9e8f' },
    { id: 'cat-work', name: '工作', color: '#3b82f6' },
    { id: 'cat-life', name: '生活', color: '#f59e0b' }
  ];

  var memory = new Map();
  var persistenceErrorHandler = null;

  function canUseStorage() {
    try {
      var key = '__timelog_test__';
      window.localStorage.setItem(key, '1');
      window.localStorage.removeItem(key);
      return true;
    } catch (error) {
      return false;
    }
  }

  var storageAvailable = typeof window !== 'undefined' && canUseStorage();

  function notifyError(error) {
    var normalized = error || new Error('本机存储不可用');
    if (typeof persistenceErrorHandler === 'function') {
      try {
        persistenceErrorHandler(normalized);
      } catch (ignored) {}
    }
  }

  function readRaw(key) {
    if (memory.has(key)) return memory.get(key);
    if (!storageAvailable) return null;
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      notifyError(error);
      return null;
    }
  }

  function writeRaw(key, value) {
    memory.set(key, value);
    if (!storageAvailable) {
      notifyError(new Error('本机存储不可用'));
      return false;
    }
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (error) {
      notifyError(error);
      return false;
    }
  }

  function removeRaw(key) {
    memory.delete(key);
    if (!storageAvailable) return false;
    try {
      window.localStorage.removeItem(key);
      return true;
    } catch (error) {
      notifyError(error);
      return false;
    }
  }

  function readJson(key) {
    var raw = readRaw(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      return writeRaw(key, JSON.stringify(value));
    } catch (error) {
      notifyError(error);
      return false;
    }
  }

  function defaultSettings() {
    return {
      version: 1,
      categories: DEFAULT_CATEGORIES.map(function (category) {
        return { id: category.id, name: category.name, color: category.color };
      }),
      writeBack: true,
      theme: 'system'
    };
  }

  function sanitizeCategories(input) {
    var source = Array.isArray(input) ? input : [];
    var result = [];
    var seen = new Set();
    for (var i = 0; i < source.length; i += 1) {
      var item = source[i] || {};
      var name = U.trimOrEmpty(item.name);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      result.push({
        id: item.id || U.uuid(),
        name: name,
        color: U.normalizeHexColor(item.color, CATEGORY_PALETTE[result.length % CATEGORY_PALETTE.length])
      });
    }
    if (!result.length) {
      return DEFAULT_CATEGORIES.map(function (category) {
        return { id: category.id, name: category.name, color: category.color };
      });
    }
    return result;
  }

  function sanitizeSettings(input) {
    var source = input && typeof input === 'object' ? input : {};
    var defaults = defaultSettings();
    return {
      version: 1,
      categories: sanitizeCategories(source.categories),
      writeBack: source.writeBack === undefined ? defaults.writeBack : !!source.writeBack,
      theme: source.theme === 'light' || source.theme === 'dark' || source.theme === 'system' ? source.theme : 'system'
    };
  }

  function loadSettings() {
    var stored = readJson(SETTINGS_KEY);
    return sanitizeSettings(stored);
  }

  function saveSettings(settings) {
    return writeJson(SETTINGS_KEY, sanitizeSettings(settings));
  }

  function nextCategoryColor(categories) {
    var used = new Set((categories || []).map(function (category) { return category.color; }));
    for (var i = 0; i < CATEGORY_PALETTE.length; i += 1) {
      if (!used.has(CATEGORY_PALETTE[i])) return CATEGORY_PALETTE[i];
    }
    var index = (categories ? categories.length : 0) % CATEGORY_PALETTE.length;
    return CATEGORY_PALETTE[index];
  }

  function colorForCategory(name, categories) {
    var target = U.trimOrEmpty(name);
    var list = categories || [];
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].name === target) return list[i].color || CATEGORY_PALETTE[0];
    }
    var hash = 0;
    for (var j = 0; j < target.length; j += 1) hash = (hash * 31 + target.charCodeAt(j)) >>> 0;
    return CATEGORY_PALETTE[hash % CATEGORY_PALETTE.length];
  }

  function draftKey(dirId, date) {
    return DRAFT_PREFIX + encodeURIComponent(dirId || 'none') + '.' + date;
  }

  function blankDraft(date) {
    return {
      version: 1,
      date: date,
      diary: '',
      wake: '',
      sleep: '',
      entries: [],
      uid: null,
      uidPending: false,
      dirty: false,
      baseHash: null,
      fileExisted: false,
      truncatedPending: false,
      parseWarning: false,
      parseMessages: [],
      savedAt: null,
      updatedAt: Date.now()
    };
  }

  function sanitizeEntry(entry) {
    var source = entry || {};
    return {
      id: source.id || U.uuid(),
      category: source.category === undefined || source.category === null ? '' : String(source.category),
      start: source.start === undefined || source.start === null ? '' : String(source.start),
      end: source.end === undefined || source.end === null ? '' : String(source.end),
      description: source.description === undefined || source.description === null ? '' : String(source.description),
      source: source.source === 'timer' ? 'timer' : undefined,
      timerId: source.timerId ? String(source.timerId) : undefined,
      truncated: !!source.truncated
    };
  }

  function sanitizeDraft(input, date) {
    var source = input && typeof input === 'object' ? input : {};
    var actualDate = source.date || date;
    var draft = blankDraft(actualDate);
    draft.diary = source.diary === undefined || source.diary === null ? '' : String(source.diary);
    draft.wake = source.wake === undefined || source.wake === null ? '' : String(source.wake);
    draft.sleep = source.sleep === undefined || source.sleep === null ? '' : String(source.sleep);
    draft.entries = Array.isArray(source.entries) ? source.entries.map(sanitizeEntry) : [];
    draft.uid = /^\d{14}$/.test(String(source.uid || '')) ? String(source.uid) : null;
    draft.uidPending = !!source.uidPending;
    draft.dirty = !!source.dirty;
    draft.baseHash = typeof source.baseHash === 'string' ? source.baseHash : null;
    draft.fileExisted = !!source.fileExisted;
    draft.truncatedPending = !!source.truncatedPending;
    draft.parseWarning = !!source.parseWarning;
    draft.parseMessages = Array.isArray(source.parseMessages)
      ? source.parseMessages.map(String).filter(Boolean)
      : [];
    draft.savedAt = Number.isFinite(source.savedAt) ? source.savedAt : null;
    draft.updatedAt = Number.isFinite(source.updatedAt) ? source.updatedAt : Date.now();
    return draft;
  }

  function loadDraft(dirId, date) {
    var stored = readJson(draftKey(dirId, date));
    if (!stored) return null;
    return sanitizeDraft(stored, date);
  }

  function saveDraft(dirId, draft) {
    var value = sanitizeDraft(draft, draft.date);
    value.updatedAt = Date.now();
    return writeJson(draftKey(dirId, value.date), value);
  }

  function removeDraft(dirId, date) {
    return removeRaw(draftKey(dirId, date));
  }

  function moveDrafts(fromDirId, toDirId) {
    if (!fromDirId || !toDirId || fromDirId === toDirId) return 0;
    var dates = listDraftDates(fromDirId);
    var moved = 0;
    for (var i = 0; i < dates.length; i += 1) {
      var source = loadDraft(fromDirId, dates[i]);
      if (!source) continue;
      var target = loadDraft(toDirId, dates[i]);
      if (!target || source.updatedAt >= target.updatedAt) {
        if (saveDraft(toDirId, source)) {
          moved += 1;
          removeDraft(fromDirId, dates[i]);
        }
      }
    }
    return moved;
  }

  function listDraftDates(dirId) {
    var prefix = DRAFT_PREFIX + encodeURIComponent(dirId || 'none') + '.';
    var keys = [];
    var seen = new Set();
    if (storageAvailable) {
      try {
        for (var i = 0; i < window.localStorage.length; i += 1) {
          var key = window.localStorage.key(i);
          if (key && key.indexOf(prefix) === 0 && !seen.has(key)) {
            seen.add(key);
            keys.push(key);
          }
        }
      } catch (error) {
        notifyError(error);
      }
    }
    memory.forEach(function (value, key) {
      if (key.indexOf(prefix) === 0 && !seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    });
    return keys
      .map(function (key) { return key.slice(prefix.length); })
      .filter(function (date) { return /^\d{4}-\d{2}-\d{2}$/.test(date); });
  }

  function listPendingDates(dirId) {
    return listDraftDates(dirId).filter(function (date) {
      var draft = loadDraft(dirId, date);
      return !!draft && draft.dirty && draft.truncatedPending;
    });
  }

  function loadTimer() {
    var value = readJson(TIMER_KEY);
    if (!value || typeof value !== 'object') return null;
    if (!value.id || !value.startDate || !value.startTime || !value.category) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value.startDate))) return null;
    var startTime = U.normalizeTime(value.startTime);
    var category = U.trimOrEmpty(value.category);
    if (!startTime || !category) return null;
    return {
      id: String(value.id),
      dirId: value.dirId ? String(value.dirId) : null,
      startDate: String(value.startDate),
      startTime: startTime,
      category: category,
      description: value.description ? String(value.description) : '',
      createdAt: Number.isFinite(value.createdAt) ? value.createdAt : Date.now()
    };
  }

  function saveTimer(timer) {
    return writeJson(TIMER_KEY, timer);
  }

  function clearTimer() {
    return removeRaw(TIMER_KEY);
  }

  function loadLastUid() {
    var value = readRaw(UID_KEY);
    return /^\d{14}$/.test(String(value || '')) ? String(value) : null;
  }

  function saveLastUid(uid) {
    return writeRaw(UID_KEY, String(uid || ''));
  }

  function nextUid() {
    var uid = U.nextUid(loadLastUid(), new Date());
    saveLastUid(uid);
    return uid;
  }

  function loadWtaDir() {
    var value = readJson(WTA_DIR_KEY);
    if (!value || !value.dirId || !value.name) return null;
    return { dirId: String(value.dirId), name: String(value.name) };
  }

  function saveWtaDir(value) {
    return writeJson(WTA_DIR_KEY, value);
  }

  function loadRecordSort() {
    var value = readRaw(RECORD_SORT_KEY);
    return RECORD_SORTS.indexOf(value) !== -1 ? value : 'time-asc';
  }

  function saveRecordSort(value) {
    var mode = RECORD_SORTS.indexOf(value) !== -1 ? value : 'time-asc';
    return writeRaw(RECORD_SORT_KEY, mode);
  }

  function setPersistenceErrorHandler(handler) {
    persistenceErrorHandler = typeof handler === 'function' ? handler : null;
  }

  return {
    defaultSettings: defaultSettings,
    sanitizeSettings: sanitizeSettings,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    nextCategoryColor: nextCategoryColor,
    colorForCategory: colorForCategory,
    blankDraft: blankDraft,
    loadDraft: loadDraft,
    saveDraft: saveDraft,
    moveDrafts: moveDrafts,
    listPendingDates: listPendingDates,
    loadTimer: loadTimer,
    saveTimer: saveTimer,
    clearTimer: clearTimer,
    nextUid: nextUid,
    loadWtaDir: loadWtaDir,
    saveWtaDir: saveWtaDir,
    loadRecordSort: loadRecordSort,
    saveRecordSort: saveRecordSort,
    setPersistenceErrorHandler: setPersistenceErrorHandler
  };
});