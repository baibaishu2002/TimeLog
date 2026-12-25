(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  var U = TL.util;
  var D = TL.dates;
  var Store = TL.store;
  var Storage = TL.storage;
  var R = Storage && Storage.reviewCache;
  var UI = TL.ui;
  var M = TL.markdown;
  var V = TL.validate;

  var state = {
    settings: Store.defaultSettings(),
    storage: null,
    todayDate: '',
    selectedDate: '',
    view: 'timer',
    timer: null,
    draft: null,
    drafts: new Map(),
    review: { scope: 'day', anchor: '', pinnedName: null },
    analysis: { tab: 'today' },
    banners: new Map(),
    currentView: null,
    effectiveTheme: 'light',
    persistenceErrorNotified: false,
    finalizingTimer: false,
    ticking: false,
    saving: false,
    startingTimer: false,
    pickingDirectory: false,
    modalHistory: false,
    openSeq: 0,
    initialized: false
  };

  var reviewCache = new Map();
  var tickHandle = null;

  function fallbackStorage() {
    return {
      backend: null,
      backendLabel: '未连接',
      dirId: null,
      dirName: '',
      ready: false,
      writable: false,
      needsPick: false,
      needsPermission: false,
      permission: 'none',
      warning: '',
      error: '存储未初始化',
      bridgeAvailable: false,
      directoryApiAvailable: false,
      opfsAvailable: false,
      adapterKind: null
    };
  }

  function getStorage() {
    return state.storage || fallbackStorage();
  }

  function getDirId() {
    var storage = getStorage();
    return storage.dirId || 'none';
  }

  function getSettings() {
    return state.settings;
  }

  function getDraft() {
    return state.draft;
  }

  function getSelectedDate() {
    return state.selectedDate;
  }

  function getTodayDate() {
    return state.todayDate;
  }

  function getTimer() {
    return state.timer;
  }

  function getReviewState() {
    return state.review;
  }

  function setReviewState(patch) {
    state.review = Object.assign({}, state.review, patch || {});
  }

  function getAnalysisState() {
    return state.analysis;
  }

  function setAnalysisState(patch) {
    state.analysis = Object.assign({}, state.analysis, patch || {});
  }

  function isDayEditorActive() {
    return state.view === 'analysis' && state.analysis.tab === 'today';
  }

  function getEffectiveTheme() {
    return state.effectiveTheme;
  }

  function updateDocumentTitle() {
    var names = { timer: '计时', analysis: '分析', settings: '设置' };
    document.title = '时间记录 · ' + (names[state.view] || '计时');
  }

  function tabButton(view, label) {
    var node = UI.el('button', {
      class: 'tab-button',
      type: 'button',
      dataset: { view: view },
      text: label,
      'aria-label': label
    });
    node.addEventListener('click', function () {
      switchView(view, { push: true });
    });
    return node;
  }

  function buildShell() {
    var tabbar = document.getElementById('tabbar');
    UI.clear(tabbar);
    tabbar.appendChild(tabButton('timer', '计时'));
    tabbar.appendChild(tabButton('analysis', '分析'));
    tabbar.appendChild(tabButton('settings', '设置'));
  }

  function updateShell() {
    var buttons = document.querySelectorAll('.tab-button');
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].classList.toggle('is-active', buttons[i].dataset.view === state.view);
      if (buttons[i].dataset.view === 'timer') {
        buttons[i].classList.toggle('has-running-timer', !!state.timer);
      }
    }
    updateDocumentTitle();
  }

  function setBanner(id, data) {
    state.banners.set(id, data);
    renderBanners();
  }

  function clearBanner(id) {
    if (state.banners.delete(id)) renderBanners();
  }

  function renderBanners() {
    var container = document.getElementById('banners');
    if (!container) return;
    UI.clear(container);
    state.banners.forEach(function (banner, id) {
      var tone = banner.type || 'info';
      var row = UI.el('div', { class: 'banner banner-' + tone }, [
        UI.el('span', { class: 'banner-icon' }, UI.icon(tone === 'error' ? 'alert' : 'clock')),
        UI.el('div', { class: 'banner-text', text: banner.text })
      ]);
      if (banner.actionLabel && typeof banner.onAction === 'function') {
        var action = UI.el('button', {
          class: 'banner-action',
          type: 'button',
          text: banner.actionLabel
        });
        action.addEventListener('click', function () { banner.onAction(); });
        row.appendChild(action);
      }
      if (banner.dismissible) {
        var close = UI.el('button', {
          class: 'icon-button banner-close',
          type: 'button',
          'aria-label': '关闭提示'
        }, UI.icon('close'));
        close.addEventListener('click', function () { clearBanner(id); });
        row.appendChild(close);
      }
      container.appendChild(row);
    });
  }

  function refreshPendingBanners() {
    Array.from(state.banners.keys()).forEach(function (id) {
      if (id.indexOf('pending:') === 0) state.banners.delete(id);
    });
    var dirId = getDirId();
    if (dirId) {
      var dates = Store.listPendingDates(dirId);
      dates.forEach(function (date) {
        state.banners.set('pending:' + date, {
          type: 'warning',
          text: D.formatDateCN(date, { withWeekday: false }) + ' 有计时截断形成的记录尚未保存',
          actionLabel: '前往',
          onAction: function () { openDate(date); }
        });
      });
    }
    renderBanners();
  }

  function handlePersistenceError(error) {
    setBanner('persist-error', {
      type: 'error',
      text: '本机草稿或设置保存失败，请立即保存到每日文件；关闭页面可能丢失修改。'
    });
    if (!state.persistenceErrorNotified) {
      state.persistenceErrorNotified = true;
      UI.showToast(error && error.message ? error.message : '本机存储不可用', { type: 'error' });
    }
  }

  function applyTheme(themeSetting) {
    state.effectiveTheme = UI.applyTheme(themeSetting);
    if (state.currentView && typeof state.currentView.onThemeChange === 'function') {
      state.currentView.onThemeChange(state.effectiveTheme);
    }
  }

  function commitSettings() {
    var sanitized = Store.sanitizeSettings(state.settings);
    var existingById = new Map();
    (Array.isArray(state.settings.categories) ? state.settings.categories : []).forEach(function (category) {
      if (category && category.id && !existingById.has(category.id)) existingById.set(category.id, category);
    });
    var reused = new Set();
    var categories = sanitized.categories.map(function (item) {
      var existing = existingById.get(item.id);
      if (existing && !reused.has(existing)) {
        reused.add(existing);
        existing.name = item.name;
        existing.color = item.color;
        return existing;
      }
      return item;
    });
    state.settings.version = 1;
    state.settings.categories = categories;
    state.settings.writeBack = sanitized.writeBack;
    state.settings.theme = sanitized.theme;
    var saved = Store.saveSettings(state.settings);
    if (document.documentElement.dataset.theme !== UI.effectiveTheme(state.settings.theme)) {
      applyTheme(state.settings.theme);
    }
    if (state.currentView && typeof state.currentView.onSettingsChange === 'function') {
      state.currentView.onSettingsChange(state.settings);
    }
    return saved;
  }

  function setTheme(theme) {
    state.settings.theme = theme;
    Store.saveSettings(state.settings);
    applyTheme(theme);
    if (state.view === 'settings') {
      refreshView();
    } else {
      updateShell();
    }
  }

  function ensureCategory(name) {
    var trimmed = U.trimOrEmpty(name);
    if (!trimmed) return null;
    for (var i = 0; i < state.settings.categories.length; i += 1) {
      if (state.settings.categories[i].name === trimmed) {
        return { category: state.settings.categories[i], added: false };
      }
    }
    var category = {
      id: U.uuid(),
      name: trimmed,
      color: Store.nextCategoryColor(state.settings.categories)
    };
    state.settings.categories.push(category);
    Store.saveSettings(state.settings);
    return { category: category, added: true };
  }

  function getCategoryColor(name) {
    return Store.colorForCategory(name, state.settings.categories);
  }

  function draftFromFile(date, parsed, hash) {
    var draft = Store.blankDraft(date);
    draft.diary = parsed.diary;
    draft.wake = parsed.wake || '';
    draft.sleep = parsed.sleep || '';
    draft.entries = parsed.entries.map(function (entry) {
      return {
        id: entry.id || U.uuid(),
        category: entry.category,
        start: entry.start,
        end: entry.end,
        description: entry.description
      };
    });
    draft.uid = parsed.uid || null;
    draft.uidPending = !!parsed.uidMissing;
    if (!draft.uid) {
      draft.uid = Store.nextUid();
      draft.uidPending = true;
    }
    draft.dirty = false;
    draft.baseHash = hash;
    draft.fileExisted = true;
    draft.parseWarning = parsed.warnings.length > 0;
    draft.parseMessages = parsed.warnings.slice();
    return draft;
  }

  function mergeDraft(date, stored, fileResult) {
    var result;
    var fileOk = fileResult && fileResult.ok;
    var exists = fileOk && fileResult.exists;

    if (exists) {
      var parsed = M.parse(fileResult.text);
      if (stored && stored.dirty) {
        result = stored;
        if (!result.uid && parsed.uid) result.uid = parsed.uid;
        if (!result.uid) {
          result.uid = Store.nextUid();
          result.uidPending = true;
        }
        if (stored.baseHash && stored.baseHash === fileResult.hash) {
          result.externalConflict = null;
          if (parsed.warnings.length) {
            result.parseWarning = true;
            var merged = new Set((result.parseMessages || []).concat(parsed.warnings));
            result.parseMessages = Array.from(merged);
          }
        } else {
          result.externalConflict = stored.fileExisted === false ? 'created' : 'modified';
        }
        result.readError = null;
      } else {
        result = draftFromFile(date, parsed, fileResult.hash);
      }
    } else if (fileOk && !exists) {
      if (stored) {
        result = stored;
        if (stored.fileExisted) {
          result.externalConflict = 'deleted';
          if (!result.dirty) result.dirty = true;
        } else {
          result.externalConflict = null;
        }
        result.readError = null;
        if (!result.uid && result.dirty) {
          result.uid = Store.nextUid();
          result.uidPending = true;
        }
      } else {
        result = Store.blankDraft(date);
      }
    } else {
      if (stored) {
        result = stored;
        if (fileResult && fileResult.ok === false && fileResult.code !== 'not-ready') {
          result.readError = fileResult.message || '读取每日文件失败';
        }
        if (!result.uid && result.dirty) {
          result.uid = Store.nextUid();
          result.uidPending = true;
        }
      } else {
        result = Store.blankDraft(date);
        if (fileResult && fileResult.ok === false && fileResult.code !== 'not-ready') {
          result.readError = fileResult.message || '读取每日文件失败';
        }
      }
    }
    return result;
  }

  async function ensureDraft(date, options) {
    var opts = options || {};
    var dirId = opts.dirId || getDirId();
    var cached = state.drafts.get(date);
    if (cached && cached.__dirId === dirId && !opts.force) return cached;

    var stored = Store.loadDraft(dirId, date);
    var fileResult = null;
    var useStorage = dirId === getDirId() && getStorage().ready;
    if (useStorage) {
      fileResult = await Storage.readDate(date);
    } else if (dirId === getDirId()) {
      fileResult = { ok: false, exists: false, code: 'not-ready', message: getStorage().error || '尚未选择数据文件夹' };
    }

    var draft = mergeDraft(date, stored, fileResult);
    draft.__dirId = dirId;
    state.drafts.set(date, draft);
    if (date === state.selectedDate && dirId === getDirId()) state.draft = draft;

    if (draft.dirty || stored) {
      Store.saveDraft(dirId, draft);
    }
    return draft;
  }

  async function openDate(date, options) {
    if (!D.fromISO(date)) return;
    var opts = options || {};
    var seq = state.openSeq + 1;
    state.openSeq = seq;
    var previousDate = state.selectedDate;
    var previousView = state.view;
    var previousTab = state.analysis.tab;
    state.selectedDate = date;
    var draft;
    try {
      draft = await ensureDraft(date, { force: true });
    } catch (error) {
      draft = state.drafts.get(date) || Store.blankDraft(date);
      draft.readError = error && error.message ? error.message : '读取每日文件失败';
      draft.__dirId = getDirId();
      state.drafts.set(date, draft);
    }
    if (seq !== state.openSeq) return;
    state.draft = draft;
    // 读取文件期间用户可能已经切换视图；此时不要强行把界面拉回今日详细。
    if (state.view !== previousView) return;
    state.analysis.tab = 'today';
    if (state.view !== 'analysis') {
      state.view = 'analysis';
      if (opts.push !== false) pushViewHistory('analysis');
    }
    mountCurrentView();
    updateShell();
    renderBanners();
    if (previousDate !== date || previousView !== state.view || previousTab !== 'today') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function stepDate(amount) {
    var next = D.addDays(state.selectedDate, amount);
    if (next) openDate(next);
  }

  function goToday() {
    openDate(state.todayDate);
  }

  function pushViewHistory(view) {
    try {
      history.pushState({ tlView: view }, '');
    } catch (error) {}
  }

  function switchView(view, options) {
    if (['timer', 'analysis', 'settings'].indexOf(view) === -1) return;
    var opts = options || {};
    if (state.view === view) return;
    if (UI.isModalOpen()) UI.closeModal();
    state.view = view;
    if (opts.push !== false) pushViewHistory(view);
    mountCurrentView();
    updateShell();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function mountCurrentView() {
    if (state.currentView && typeof state.currentView.destroy === 'function') {
      try {
        state.currentView.destroy();
      } catch (error) {}
    }
    state.currentView = null;
    var viewRoot = document.getElementById('view-root');
    if (!viewRoot) return;
    UI.clear(viewRoot);
    if (state.view === 'analysis' && TL.views && TL.views.analysis) {
      state.currentView = TL.views.analysis.mount(viewRoot);
    } else if (state.view === 'settings' && TL.views && TL.views.settings) {
      state.currentView = TL.views.settings.mount(viewRoot);
    } else if (TL.views && TL.views.timer) {
      state.currentView = TL.views.timer.mount(viewRoot);
    }
    updateShell();
  }

  function refreshView() {
    mountCurrentView();
  }

  function updateDraft(mutator, options) {
    var opts = options || {};
    var draft = state.draft;
    if (!draft) return null;
    if (typeof mutator === 'function') mutator(draft);
    if (opts.dirty !== false) {
      draft.dirty = true;
      draft.updatedAt = Date.now();
    }
    if (opts.persist !== false) {
      Store.saveDraft(getDirId(), draft);
    }
    return draft;
  }

  function getDraftForDate(date) {
    var target = date || state.selectedDate;
    var dirId = getDirId();
    var cached = state.drafts.get(target);
    if (cached && cached.__dirId === dirId) return cached;
    if (target === state.selectedDate && state.draft && state.draft.__dirId === dirId) return state.draft;
    return null;
  }

  function ensureDraftForDate(date) {
    return ensureDraft(date);
  }

  function updateDraftForDate(date, mutator, options) {
    var target = date || state.selectedDate;
    var opts = options || {};
    var draft = getDraftForDate(target);
    if (!draft) return null;
    if (typeof mutator === 'function') mutator(draft);
    if (opts.dirty !== false) {
      draft.dirty = true;
      draft.updatedAt = Date.now();
    }
    if (opts.persist !== false) {
      Store.saveDraft(getDirId(), draft);
    }
    if (target === state.selectedDate) state.draft = draft;
    return draft;
  }

  function reloadExternal(date) {
    return Storage.readDate(date).then(function (fileResult) {
      var draft;
      if (!fileResult.ok) {
        UI.showToast(fileResult.message || '读取文件失败', { type: 'error' });
        return null;
      }
      if (fileResult.exists) {
        var parsed = M.parse(fileResult.text);
        draft = draftFromFile(date, parsed, fileResult.hash);
      } else {
        draft = Store.blankDraft(date);
      }
      draft.__dirId = getDirId();
      state.drafts.set(date, draft);
      if (date === state.selectedDate) state.draft = draft;
      Store.saveDraft(getDirId(), draft);
      clearReviewCacheForDate(date);
      if (isDayEditorActive()) refreshView();
      updateShell();
      UI.showToast(fileResult.exists ? '已重新读取外部文件' : '外部文件已不存在，已载入空白记录', { type: 'info' });
      return draft;
    });
  }

  function showStorageDialog(message) {
    var storage = getStorage();
    var canPick = (storage.backend === 'fsa' || storage.backend === 'wta') && (storage.needsPick || !storage.ready);
    var actionLabel = storage.needsPermission ? '重新授权' : canPick ? '选择数据文件夹' : '知道了';
    var detail = message || (storage.needsPermission ? '需要重新授权数据文件夹后才能保存。' : '请选择数据文件夹后再保存。');
    if (storage.backend === 'opfs') {
      detail = storage.error || storage.warning || '浏览器内部存储暂时不可用。';
    }
    if (!storage.backend) {
      detail = storage.error || '当前环境不支持文件夹授权或内部存储。';
    }
    return UI.showModal({
      title: '数据存储不可用',
      message: detail,
      dismissible: true,
      actions: canPick || storage.needsPermission
        ? [
            {
              label: actionLabel,
              value: 'pick',
              style: 'primary',
              onClick: async function () {
                var result = await Storage.ensureReady({ interactive: true });
                if (!result.ok) {
                  UI.setDialogError(result.message || '未能获得数据文件夹权限');
                  return false;
                }
                refreshStorageStatus();
                refreshPendingBanners();
                if (isDayEditorActive() || state.view === 'settings' || state.view === 'timer') refreshView();
                UI.showToast('数据文件夹已就绪，请再次保存', { type: 'success' });
                return true;
              }
            },
            { label: '取消', value: null, style: 'secondary' }
          ]
        : [{ label: '知道了', value: true, style: 'primary' }]
    });
  }

  function conflictDetails(fileResult) {
    var details = [];
    if (!fileResult.exists) {
      details.push('每日文件已在外部被删除。');
    } else {
      details.push('每日文件在应用打开期间被其他程序修改。');
    }
    details.push('重新读取会丢弃当前未保存编辑；保留当前编辑后，再次保存会要求确认覆盖。');
    return details;
  }

  async function saveCurrentInner() {
    var draft = state.draft;
    if (!draft) return;
    if (state.timer) {
      await UI.showModal({
        title: '无法保存',
        message: '存在计时中的条目，请先结束计时后再保存。',
        actions: [{ label: '知道了', value: true, style: 'primary' }]
      });
      return;
    }
    if (!state.settings.writeBack) {
      var choice = await UI.showModal({
        title: '无法保存',
        message: '请先开启直接写回文件',
        actions: [
          { label: '去设置', value: 'settings', style: 'primary' },
          { label: '取消', value: null, style: 'secondary' }
        ]
      });
      if (choice === 'settings') switchView('settings', { push: true });
      return;
    }
    var validation = V.validateRecord(draft);
    if (!validation.ok) {
      await UI.showErrors(validation.errors);
      return;
    }

    var ready = await Storage.ensureReady({ interactive: true });
    if (!ready.ok) {
      refreshStorageStatus();
      await showStorageDialog(ready.message);
      return;
    }
    refreshStorageStatus();

    var current = await Storage.readDate(draft.date);
    if (!current.ok) {
      await UI.showModal({
        title: '保存失败',
        message: current.message || '读取当前每日文件失败，未写入任何内容。',
        tone: 'danger',
        actions: [{ label: '知道了', value: true, style: 'primary' }]
      });
      return;
    }

    var hasConflict = current.exists
      ? !draft.baseHash || current.hash !== draft.baseHash
      : draft.fileExisted || draft.baseHash !== null;

    if (hasConflict) {
      draft.externalConflict = current.exists ? 'modified' : 'deleted';
      if (!draft.forceOverwrite) {
        var conflictChoice = await UI.showModal({
          title: '文件已在外部修改',
          message: '为避免覆盖外部内容，保存已暂停。请选择如何处理：',
          details: conflictDetails(current),
          dismissible: true,
          actions: [
            { label: '重新读取（丢弃当前编辑）', value: 'reload', style: 'secondary' },
            { label: '保留当前编辑', value: 'keep', style: 'primary' }
          ]
        });
        if (conflictChoice === 'reload') {
          await reloadExternal(draft.date);
          return;
        }
        if (conflictChoice === 'keep') {
          draft.forceOverwrite = true;
          Store.saveDraft(getDirId(), draft);
          if (isDayEditorActive()) refreshView();
          UI.showToast('已保留当前编辑；再次保存时将确认覆盖外部修改', { type: 'warning' });
        }
        return;
      }
      var overwrite = await UI.confirm({
        title: '确认覆盖外部修改？',
        message: '外部文件的内容将与当前编辑不同。继续保存会用当前编辑覆盖外部文件。',
        confirmLabel: '覆盖保存',
        danger: true
      });
      if (!overwrite) {
        await UI.showModal({
          title: '文件已在外部修改',
          message: '保存已取消。你可以重新读取外部文件，或保留当前编辑后再次保存。',
          actions: [{ label: '知道了', value: true, style: 'primary' }]
        });
        return;
      }
    }

    if (draft.parseWarning) {
      var rewrite = await UI.confirm({
        title: '文件包含无法识别的内容',
        message: '保存将按标准格式重写整个每日文件，无法识别的原有内容会被移除。是否继续？',
        confirmLabel: '按标准格式保存',
        danger: true
      });
      if (!rewrite) return;
    }

    var prepared = validation.record;
    var uid = draft.uid || Store.nextUid();
    prepared.uid = uid;
    var text = M.serialize(prepared, { uid: uid });

    var writeResult = await Storage.writeDate(draft.date, text);
    if (!writeResult.ok) {
      refreshStorageStatus();
      await UI.showModal({
        title: '保存失败',
        message: writeResult.message || '写入每日文件失败，当前编辑仍保留在本机草稿中。',
        tone: 'danger',
        actions: [{ label: '知道了', value: true, style: 'primary' }]
      });
      return;
    }

    draft.diary = prepared.diary;
    draft.wake = prepared.wake;
    draft.sleep = prepared.sleep;
    draft.entries = prepared.entries.map(function (entry) {
      return {
        id: entry.id || U.uuid(),
        category: entry.category,
        start: entry.start,
        end: entry.end,
        description: entry.description
      };
    });
    draft.uid = uid;
    draft.uidPending = false;
    draft.dirty = false;
    draft.baseHash = U.hashText(text);
    draft.fileExisted = true;
    draft.parseWarning = false;
    draft.parseMessages = [];
    draft.truncatedPending = false;
    draft.externalConflict = null;
    draft.forceOverwrite = false;
    draft.savedAt = Date.now();
    draft.readError = null;
    Store.saveDraft(getDirId(), draft);
    clearBanner('pending:' + draft.date);
    var savedValue = parseSavedRecord(text, {
      size: writeResult && writeResult.size !== undefined ? writeResult.size : null,
      modified: writeResult && writeResult.modified !== undefined ? writeResult.modified : null
    });
    var savedUpdates = new Map();
    savedUpdates.set(draft.date, savedValue);
    await applyReviewChanges(getDirId(), savedUpdates, []);
    refreshPendingBanners();
    var savedStorage = getStorage();
    if (savedStorage.backend === 'opfs' || savedStorage.backend === 'idb' || savedStorage.backend === 'local') {
      UI.showToast('已保存到应用内部存储 · ' + D.pathForDate('', draft.date), { type: 'success' });
    } else {
      UI.showToast('已保存到 ' + D.pathForDate('', draft.date), { type: 'success' });
    }
    if (isDayEditorActive()) refreshView();
    updateShell();
  }

  function saveCurrent() {
    if (state.saving) return Promise.resolve();
    state.saving = true;
    return saveCurrentInner().finally(function () {
      state.saving = false;
    });
  }

  function getReviewCacheMapFor(dirId) {
    var key = dirId || 'none';
    if (!reviewCache.has(key)) reviewCache.set(key, new Map());
    return reviewCache.get(key);
  }

  function clearReviewCache() {
    reviewCache.clear();
  }

  function clearReviewCacheForDate(date) {
    var dirId = getDirId();
    var map = getReviewCacheMapFor(dirId);
    map.delete(date);
    if (R && dirId && dirId !== 'none' && date) {
      try {
        R.deleteMany(dirId, [date]).catch(function () {});
      } catch (error) {}
    }
  }

  function parseSavedRecord(text, meta) {
    var parsed = M.parse(text);
    return {
      ok: true,
      exists: true,
      hash: U.hashText(text),
      record: M.recordFromParsed(parsed),
      warnings: parsed.warnings.slice(),
      size: meta && meta.size !== undefined ? meta.size : null,
      modified: meta && meta.modified !== undefined ? meta.modified : null
    };
  }

  async function getCachedRecords(startDate, endDate) {
    var result = new Map();
    var dirId = getDirId();
    if (!dirId || dirId === 'none' || !startDate || !endDate) return result;
    var memory = reviewCache.get(dirId);
    if (memory) {
      memory.forEach(function (value, date) {
        if (date >= startDate && date <= endDate && value && value.exists && value.record) {
          result.set(date, value);
        }
      });
    }
    if (R) {
      try {
        var stored = await R.getRange(dirId, startDate, endDate);
        if (getDirId() === dirId) {
          var targetMap = getReviewCacheMapFor(dirId);
          stored.forEach(function (value, date) {
            if (!result.has(date)) {
              result.set(date, value);
              targetMap.set(date, value);
            }
          });
        }
      } catch (error) {}
    }
    return result;
  }

  async function scanReviewMonth(dateIso) {
    if (typeof Storage.scanMonth !== 'function') {
      return { ok: true, supported: false, entries: new Map() };
    }
    return Storage.scanMonth(dateIso);
  }

  async function readReviewRecord(date, meta) {
    var storage = getStorage();
    if (!storage.ready) {
      return {
        ok: false,
        exists: false,
        record: null,
        code: 'not-ready',
        message: storage.error || (storage.needsPermission ? '需要重新授权数据文件夹' : '尚未选择数据文件夹')
      };
    }
    var result;
    try {
      if (meta) {
        result = typeof Storage.readDateDirect === 'function'
          ? await Storage.readDateDirect(date)
          : await Storage.readDate(date);
      } else {
        result = await Storage.readDate(date);
      }
    } catch (error) {
      return {
        ok: false,
        exists: false,
        record: null,
        code: 'io',
        message: error && error.message ? error.message : '读取失败'
      };
    }
    if (!result.ok) {
      return { ok: false, exists: false, record: null, code: result.code, message: result.message };
    }
    if (!result.exists) {
      return { ok: true, exists: false, record: null, hash: null };
    }
    var metaSize = meta && meta.size !== undefined && meta.size !== null ? meta.size : null;
    var metaModified = meta && meta.modified !== undefined && meta.modified !== null ? meta.modified : null;
    var size = metaSize !== null ? metaSize : (result.size !== undefined && result.size !== null ? result.size : null);
    var modified = metaModified !== null
      ? metaModified
      : (result.lastModified !== undefined && result.lastModified !== null && result.lastModified !== 0 ? result.lastModified : null);
    return parseSavedRecord(result.text, { size: size, modified: modified });
  }

  async function applyReviewChanges(dirId, presentMap, removedDates) {
    if (!dirId || dirId === 'none' || getDirId() !== dirId) return;
    var memory = getReviewCacheMapFor(dirId);
    var hasPresent = !!(presentMap && typeof presentMap.forEach === 'function' && presentMap.size > 0);
    var hasRemoved = !!(removedDates && removedDates.length);
    if (!hasPresent && !hasRemoved) return;
    var items = [];
    if (hasPresent) {
      presentMap.forEach(function (value, date) {
        if (!value || !value.exists || !value.record) return;
        memory.set(date, value);
        items.push({
          date: date,
          hash: value.hash,
          record: value.record,
          warnings: Array.isArray(value.warnings) ? value.warnings : [],
          size: value.size === undefined ? null : value.size,
          modified: value.modified === undefined ? null : value.modified
        });
      });
    }
    if (hasRemoved) {
      for (var i = 0; i < removedDates.length; i += 1) memory.delete(removedDates[i]);
    }
    if (!R) return;
    var tasks = [];
    if (items.length) {
      tasks.push(R.putMany(dirId, items).catch(function () {}));
    }
    if (hasRemoved) {
      tasks.push(R.deleteMany(dirId, removedDates).catch(function () {}));
    }
    if (tasks.length) {
      try { await Promise.all(tasks); } catch (error) {}
    }
  }

  async function getSavedRecord(date) {
    var dirId = getDirId();
    var result = await readReviewRecord(date, null);
    if (result.ok) {
      if (result.exists) {
        var updates = new Map();
        updates.set(date, result);
        await applyReviewChanges(dirId, updates, []);
      } else {
        await applyReviewChanges(dirId, null, [date]);
      }
    }
    return result;
  }

  function refreshStorageStatus() {
    var previous = state.storage;
    state.storage = Storage.getStatus();
    if (previous && previous.dirId !== state.storage.dirId) {
      clearReviewCache();
      state.drafts.clear();
    }
    return state.storage;
  }

  async function pickDirectoryInner() {
    if (state.timer) {
      await UI.alert('计时进行中', '请先结束当前计时，再切换数据文件夹。');
      return;
    }
    var previousDirId = getDirId();
    var result = await Storage.pickDirectory();
    if (!result.ok) {
      if (!result.cancelled) UI.showToast(result.message || '选择文件夹失败', { type: 'error' });
      return;
    }
    refreshStorageStatus();
    clearReviewCache();
    state.drafts.clear();
    state.draft = null;
    clearBanner('persist-error');
    refreshPendingBanners();
    try {
      var draft = await ensureDraft(state.selectedDate, { force: true });
      state.draft = draft;
    } catch (error) {
      state.draft = Store.blankDraft(state.selectedDate);
      state.draft.__dirId = getDirId();
      state.drafts.set(state.selectedDate, state.draft);
    }
    if (isDayEditorActive() || state.view === 'settings' || state.view === 'timer') refreshView();
    updateShell();
    var name = getStorage().dirName || '数据文件夹';
    UI.showToast('已选择数据文件夹：' + name + (result.migrated ? '，已迁移 ' + result.migrated + ' 个本机草稿' : ''), { type: 'success' });
    if (previousDirId && previousDirId !== getDirId()) {
      // 旧目录草稿保留，不迁移已选目录之间的编辑。
    }
  }

  function pickDirectory() {
    if (state.pickingDirectory) return Promise.resolve();
    state.pickingDirectory = true;
    return pickDirectoryInner().finally(function () {
      state.pickingDirectory = false;
    });
  }

  async function startTimerInner(input) {
    if (state.timer) {
      await UI.alert('已有计时', '全应用同时只允许一个运行中的计时条目，请先结束当前计时。');
      return false;
    }
    var dirId = getDirId();
    if (!dirId || dirId === 'none' || dirId.indexOf('unselected-') === 0) {
      await showStorageDialog('请先选择数据文件夹，再开始计时。');
      return false;
    }
    var category = U.trimOrEmpty(input.category);
    if (!category) {
      UI.showToast('请填写计时分类', { type: 'error' });
      return false;
    }
    var startTime = U.normalizeTime(input.startTime) || U.normalizeTime(
      U.pad2(new Date().getHours()) + ':' + U.pad2(new Date().getMinutes())
    );
    var ensured = ensureCategory(category);
    if (ensured && ensured.added) UI.showToast('已添加分类「' + category + '」', { type: 'info' });

    state.todayDate = D.todayISO();
    state.selectedDate = state.todayDate;
    var draft = await ensureDraft(state.todayDate, { force: true });
    state.draft = draft;
    Store.saveDraft(getDirId(), draft);

    var timer = {
      id: U.uuid(),
      dirId: getDirId(),
      startDate: state.todayDate,
      startTime: startTime,
      category: category,
      description: String(input.description || '').replace(/[\r\n]+/g, ' ').trim(),
      createdAt: Date.now()
    };
    var saved = Store.saveTimer(timer);
    if (!saved) {
      await UI.showModal({
        title: '无法开始计时',
        message: '本机存储不可用，计时状态无法安全保留，请先解决存储问题。',
        tone: 'danger',
        actions: [{ label: '知道了', value: true, style: 'primary' }]
      });
      return false;
    }
    state.timer = timer;
    if (state.view !== 'timer') {
      state.view = 'timer';
      pushViewHistory('timer');
    }
    mountCurrentView();
    updateShell();
    renderBanners();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return true;
  }

  function startTimer(input) {
    if (state.startingTimer) return Promise.resolve(false);
    state.startingTimer = true;
    return startTimerInner(input).finally(function () {
      state.startingTimer = false;
    });
  }

  async function updateTimerInner(input) {
    if (!state.timer) return false;
    var category = U.trimOrEmpty(input.category);
    if (!category) {
      UI.showToast('请填写计时分类', { type: 'error' });
      return false;
    }
    var ensured = ensureCategory(category);
    if (ensured && ensured.added) UI.showToast('已添加分类「' + category + '」', { type: 'info' });
    var timer = Object.assign({}, state.timer, {
      category: category,
      description: String(input.description || '').replace(/[\r\n]+/g, ' ').trim()
    });
    var saved = Store.saveTimer(timer);
    if (!saved) {
      await UI.showModal({
        title: '无法修改计时',
        message: '本机存储不可用，计时状态无法安全保留，请先解决存储问题。',
        tone: 'danger',
        actions: [{ label: '知道了', value: true, style: 'primary' }]
      });
      return false;
    }
    state.timer = timer;
    if (state.view === 'timer') refreshView();
    updateShell();
    return true;
  }

  function updateTimer(input) {
    if (state.startingTimer) return Promise.resolve(false);
    state.startingTimer = true;
    return updateTimerInner(input).finally(function () {
      state.startingTimer = false;
    });
  }

  async function finalizeTimer(options) {
    if (!state.timer || state.finalizingTimer) return;
    state.finalizingTimer = true;
    var opts = options || {};
    var timer = state.timer;
    try {
      var now = opts.now instanceof Date ? opts.now : new Date();
      var nowDate = D.todayISO(now);
      var auto = !!opts.auto;
      var end = opts.end ? U.normalizeTime(opts.end) : '';
      if (!end) {
        if (nowDate > timer.startDate) {
          end = '23:55';
          auto = true;
        } else if (nowDate === timer.startDate) {
          end = U.normalizeTime(U.pad2(now.getHours()) + ':' + U.pad2(now.getMinutes()));
          var startMinutes = U.timeToMinutes(timer.startTime);
          var endMinutes = U.timeToMinutes(end);
          if (endMinutes !== null && startMinutes !== null && endMinutes < startMinutes) end = timer.startTime;
        } else {
          end = timer.startTime;
        }
      }
      if (!end) end = '23:55';

      var timerDirId = timer.dirId || getDirId();
      var draft;
      if (timerDirId === getDirId() && getStorage().ready) {
        draft = await ensureDraft(timer.startDate);
      } else if (timerDirId === getDirId()) {
        draft = await ensureDraft(timer.startDate);
      } else {
        draft = Store.loadDraft(timerDirId, timer.startDate) || Store.blankDraft(timer.startDate);
        draft.__dirId = timerDirId;
      }

      var duplicate = draft.entries.some(function (entry) { return entry.timerId === timer.id; });
      if (!duplicate) {
        draft.entries.push({
          id: U.uuid(),
          category: timer.category,
          start: timer.startTime,
          end: end,
          description: timer.description,
          source: 'timer',
          timerId: timer.id,
          truncated: !!auto
        });
        draft.dirty = true;
        if (auto) draft.truncatedPending = true;
        if (!draft.uid) {
          draft.uid = Store.nextUid();
          draft.uidPending = true;
        }
        Store.saveDraft(timerDirId, draft);
        if (timerDirId === getDirId()) {
          state.drafts.set(timer.startDate, draft);
          if (state.selectedDate === timer.startDate) state.draft = draft;
        }
      } else if (auto) {
        draft.truncatedPending = true;
        draft.dirty = true;
        draft.entries.forEach(function (entry) {
          if (entry.timerId === timer.id) entry.truncated = true;
        });
        Store.saveDraft(timerDirId, draft);
      }

      state.timer = null;
      Store.clearTimer();
      refreshPendingBanners();
      updateShell();

      if (!opts.silent) {
        if (state.view === 'timer' || isDayEditorActive()) refreshView();
        if (timerDirId === getDirId() && state.selectedDate === timer.startDate && state.view === 'timer') {
          UI.showToast(auto ? '计时已按开始日期 23:55 截断，记录尚未保存' : '计时已结束，记录已加入本机草稿', {
            type: auto ? 'warning' : 'success'
          });
        } else if (timerDirId === getDirId()) {
          UI.showToast(auto ? '计时已按开始日期 23:55 截断，记录尚未保存' : '计时已结束，记录已加入本机草稿', {
            type: auto ? 'warning' : 'success',
            action: { label: '前往该日期', onClick: function () { openDate(timer.startDate); } }
          });
        } else {
          UI.showToast('计时已结束，但记录属于之前的数据文件夹；请重新选择该文件夹后保存', { type: 'warning' });
        }
      }
    } finally {
      state.finalizingTimer = false;
    }
  }

  async function restoreTimer() {
    state.timer = Store.loadTimer();
    if (!state.timer) return;
    var timer = state.timer;
    var now = new Date();
    var today = D.todayISO(now);
    if (today > timer.startDate) {
      await finalizeTimer({ auto: true, now: now, silent: true });
      return;
    }
    // 如果上次在“加入草稿”和“清除计时状态”之间异常中断，按 timerId 去重。
    var draft = await ensureDraft(timer.startDate, { force: true });
    if (draft.entries.some(function (entry) { return entry.timerId === timer.id; })) {
      state.timer = null;
      Store.clearTimer();
      return;
    }
    if (timer.dirId && timer.dirId !== getDirId()) {
      await finalizeTimer({ auto: today > timer.startDate, now: now, silent: true });
      setBanner('timer-dir', {
        type: 'warning',
        text: '运行中的计时属于之前的数据文件夹，已结束并保存到该目录的本机草稿；请重新选择该文件夹后保存。'
      });
      return;
    }
  }

  function tickTimer() {
    if (state.ticking) return;
    state.ticking = true;
    var now = new Date();
    var today = D.todayISO(now);
    var work = Promise.resolve();
    if (state.timer && today > state.timer.startDate) {
      work = finalizeTimer({ auto: true, now: now, silent: false });
    }
    work.then(function () {
      if (today !== state.todayDate) {
        var previousToday = state.todayDate;
        state.todayDate = today;
        var followUp = null;
        if (state.selectedDate === previousToday) {
          state.selectedDate = today;
          if (isDayEditorActive()) {
            followUp = openDate(today, { push: false });
          } else {
            followUp = ensureDraft(today, { force: true });
          }
        }
        if (state.view === 'analysis' && state.analysis.tab === 'review' && state.currentView && typeof state.currentView.onDateChange === 'function') {
          state.currentView.onDateChange();
        }
        return followUp;
      }
      return null;
    }).then(function () {
      updateShell();
      if (state.currentView && typeof state.currentView.onTimerTick === 'function') {
        state.currentView.onTimerTick();
      }
    }).catch(function (error) {
      // 计时 tick 失败不应中断界面。
      console.error(error);
    }).finally(function () {
      state.ticking = false;
    });
  }

  function onVisibilityChange() {
    if (document.hidden) return;
    tickTimer();
  }

  function onModalOpened() {
    if (state.modalHistory) return;
    try {
      history.pushState({ tlModal: true }, '');
      state.modalHistory = true;
    } catch (error) {
      state.modalHistory = false;
    }
  }

  function onModalClosed() {
    state.modalHistory = false;
  }

  function onPopState(event) {
    if (UI.isModalOpen()) {
      UI.closeModal();
      state.modalHistory = false;
      return;
    }
    state.modalHistory = false;
    var nextView = event.state && event.state.tlView;
    if (nextView && ['timer', 'analysis', 'settings'].indexOf(nextView) !== -1 && nextView !== state.view) {
      state.view = nextView;
      mountCurrentView();
      updateShell();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function init() {
    if (state.initialized) return;
    state.initialized = true;
    Store.setPersistenceErrorHandler(handlePersistenceError);
    state.settings = Store.loadSettings();
    state.effectiveTheme = UI.applyTheme(state.settings.theme);

    state.todayDate = D.todayISO();
    state.selectedDate = state.todayDate;
    state.review.anchor = state.todayDate;
    buildShell();
    updateShell();
    var initialRoot = document.getElementById('view-root');
    if (initialRoot) {
      UI.clear(initialRoot);
      initialRoot.appendChild(
        UI.el('div', { class: 'app-loading' }, [
          UI.el('span', { class: 'spinner' }),
          UI.el('p', { class: 'loading-text', text: '正在准备今天的记录…' })
        ])
      );
    }

    try {
      history.replaceState({ tlView: 'timer' }, '');
    } catch (error) {}

    try {
      state.storage = await Storage.init();
    } catch (error) {
      state.storage = fallbackStorage();
      state.storage.error = error && error.message ? error.message : '存储初始化失败';
      setBanner('storage-init', {
        type: 'error',
        text: '存储初始化失败：' + state.storage.error
      });
    }

    try {
      await restoreTimer();
    } catch (error) {
      setBanner('timer-restore', {
        type: 'error',
        text: '恢复计时状态失败：' + (error && error.message ? error.message : '未知错误')
      });
    }

    try {
      state.draft = await ensureDraft(state.selectedDate, { force: true });
    } catch (error) {
      state.draft = Store.blankDraft(state.selectedDate);
      state.draft.__dirId = getDirId();
      state.draft.readError = error && error.message ? error.message : '读取每日文件失败';
      state.drafts.set(state.selectedDate, state.draft);
      setBanner('load-error', {
        type: 'error',
        text: '读取今日记录失败：' + state.draft.readError
      });
    }

    refreshPendingBanners();
    mountCurrentView();
    updateShell();
    renderBanners();

    UI.onSystemThemeChange(function () {
      if (state.settings.theme === 'system') {
        state.effectiveTheme = UI.applyTheme('system');
        if (state.currentView && typeof state.currentView.onThemeChange === 'function') {
          state.currentView.onThemeChange(state.effectiveTheme);
        }
      }
    });

    window.addEventListener('popstate', onPopState);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onVisibilityChange);
    window.addEventListener('error', function (event) {
      if (!event || !event.message) return;
      if (/ResizeObserver/i.test(event.message)) return;
      setBanner('runtime-error', {
        type: 'error',
        dismissible: true,
        text: '应用发生错误：' + event.message + '。当前编辑已尽量保留在本机草稿中。'
      });
    });
    window.addEventListener('unhandledrejection', function (event) {
      var reason = event && event.reason;
      var message = reason && reason.message ? reason.message : String(reason || '未知错误');
      if (/ResizeObserver/i.test(message)) return;
      setBanner('runtime-error', {
        type: 'error',
        dismissible: true,
        text: '应用发生错误：' + message + '。当前编辑已尽量保留在本机草稿中。'
      });
    });
    window.addEventListener('resize', U.debounce(function () {
      if (state.currentView && typeof state.currentView.onResize === 'function') {
        state.currentView.onResize();
      }
    }, 200));

    if (tickHandle) clearInterval(tickHandle);
    tickHandle = setInterval(tickTimer, 1000);
    tickTimer();
  }

  TL.app = {
    getSettings: getSettings,
    commitSettings: commitSettings,
    setTheme: setTheme,
    ensureCategory: ensureCategory,
    getCategoryColor: getCategoryColor,
    getStorage: getStorage,
    refreshStorageStatus: refreshStorageStatus,
    getDraft: getDraft,
    getSelectedDate: getSelectedDate,
    getTodayDate: getTodayDate,
    getTimer: getTimer,
    getEffectiveTheme: getEffectiveTheme,
    getReviewState: getReviewState,
    setReviewState: setReviewState,
    getAnalysisState: getAnalysisState,
    setAnalysisState: setAnalysisState,
    openDate: openDate,
    stepDate: stepDate,
    goToday: goToday,
    switchView: switchView,
    refreshView: refreshView,
    updateDraft: updateDraft,
    getDraftForDate: getDraftForDate,
    ensureDraftForDate: ensureDraftForDate,
    updateDraftForDate: updateDraftForDate,
    saveCurrent: saveCurrent,
    startTimer: startTimer,
    updateTimer: updateTimer,
    finalizeTimer: finalizeTimer,
    pickDirectory: pickDirectory,
    showStorageDialog: showStorageDialog,
    getSavedRecord: getSavedRecord,
    getCachedRecords: getCachedRecords,
    scanReviewMonth: scanReviewMonth,
    readReviewRecord: readReviewRecord,
    applyReviewChanges: applyReviewChanges,
    refreshPendingBanners: refreshPendingBanners,
    onModalOpened: onModalOpened,
    onModalClosed: onModalClosed
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);