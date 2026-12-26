(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  TL.views = TL.views || {};
  var UI = TL.ui;
  var U = TL.util;
  var D = TL.dates;
  var M = TL.markdown;
  var Store = TL.store;

  var SORT_OPTIONS = [
    { value: 'time-asc', label: '时间正序' },
    { value: 'time-desc', label: '时间倒序' },
    { value: 'category-asc', label: '分类正序' },
    { value: 'category-desc', label: '分类倒序' }
  ];

  function isActiveEntry(entry) {
    return !!(entry && (U.trimOrEmpty(entry.category) || entry.start || entry.end || U.trimOrEmpty(entry.description)));
  }

  function countChars(text) {
    var compact = String(text || '').replace(/\s+/g, '');
    if (typeof Array.from === 'function') return Array.from(compact).length;
    return compact.length;
  }

  function formatCompactDuration(minutes) {
    var value = Math.max(0, Math.round(minutes || 0));
    var hours = Math.floor(value / 60);
    var mins = value % 60;
    if (hours > 0 && mins > 0) return hours + 'h ' + mins + 'm';
    if (hours > 0) return hours + 'h';
    return mins + 'm';
  }

  function formatCenterDuration(minutes) {
    var value = Math.max(0, Math.round(minutes || 0));
    var hours = Math.floor(value / 60);
    var mins = value % 60;
    if (hours > 0) return hours + 'h ' + U.pad2(mins) + 'm';
    return mins + 'm';
  }

  function formatLegendDuration(minutes) {
    var value = Math.max(0, Math.round(minutes || 0));
    var hours = Math.floor(value / 60);
    var mins = value % 60;
    if (hours > 0 && mins > 0) return hours + '小时' + mins + '分';
    if (hours > 0) return hours + '小时';
    return mins + '分';
  }

  function formatTotalSummary(minutes) {
    var value = Math.max(0, Math.round(minutes || 0));
    var hours = Math.floor(value / 60);
    var mins = value % 60;
    if (hours > 0 && mins > 0) return hours + ' 小时 ' + mins + ' 分钟';
    if (hours > 0) return hours + ' 小时';
    return mins + ' 分钟';
  }

  function cssVar(name, fallback) {
    if (typeof getComputedStyle === 'function') {
      var value = getComputedStyle(document.documentElement).getPropertyValue(name);
      if (value && value.trim()) return value.trim();
    }
    return fallback;
  }

  function currentMinuteOfDay() {
    var now = new Date();
    return Math.max(0, Math.min(U.TIME_MAX, now.getHours() * 60 + now.getMinutes()));
  }

  function entryDurationText(entry) {
    var start = U.timeToMinutes(entry.start);
    var end = U.timeToMinutes(entry.end);
    if (start === null || end === null || end < start) return '—';
    return formatCompactDuration(end - start);
  }

  function entryTimeLabel(entry) {
    if (!entry.start && !entry.end) return '未填写时间';
    return (entry.start || '—') + ' ~ ' + (entry.end || '—');
  }

  function compareTime(a, b, direction) {
    var aStart = U.timeToMinutes(a.start);
    var bStart = U.timeToMinutes(b.start);
    if (aStart === null && bStart === null) return 0;
    if (aStart === null) return 1;
    if (bStart === null) return -1;
    if (aStart !== bStart) return (aStart - bStart) * direction;
    var aEnd = U.timeToMinutes(a.end);
    var bEnd = U.timeToMinutes(b.end);
    if (aEnd === null && bEnd === null) return 0;
    if (aEnd === null) return 1;
    if (bEnd === null) return -1;
    if (aEnd !== bEnd) return (aEnd - bEnd) * direction;
    return 0;
  }

  function compareEntries(mode, a, b) {
    if (mode === 'time-desc') return compareTime(a, b, -1);
    if (mode === 'category-asc' || mode === 'category-desc') {
      var ac = U.trimOrEmpty(a.category);
      var bc = U.trimOrEmpty(b.category);
      if (!ac && !bc) return compareTime(a, b, 1);
      if (!ac) return 1;
      if (!bc) return -1;
      var cmp = ac.localeCompare(bc, 'zh-CN');
      if (cmp === 0) cmp = ac < bc ? -1 : ac > bc ? 1 : 0;
      if (cmp !== 0) return cmp * (mode === 'category-desc' ? -1 : 1);
      return compareTime(a, b, 1);
    }
    return compareTime(a, b, 1);
  }

  function findEntryById(entries, id) {
    var list = entries || [];
    for (var i = 0; i < list.length; i += 1) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function todayView(rootEl) {
    var app = TL.app;
    var date = app.getSelectedDate();
    var today = app.getTodayDate();
    var destroyed = false;

    var notesEl = null;
    var distributionChartEl = null;
    var distributionTotalEl = null;
    var distributionFootnoteEl = null;
    var diaryCountEl = null;
    var activityListEl = null;
    var activityActionsEl = null;
    var sortButton = null;
    var sortMenu = null;
    var sortOptionButtons = [];
    var saveButton = null;
    var saveBarEl = null;

    var pinnedName = null;
    var nowKey = '';
    var sortMode = Store && typeof Store.loadRecordSort === 'function' ? Store.loadRecordSort() : 'time-asc';

    var view = UI.el('section', { class: 'view record-view' });

    function storageNote() {
      var currentStorage = app.getStorage();
      var label = '';
      var actionLabel = '';
      var action = null;
      if (!currentStorage.backend) {
        label = currentStorage.error || '当前环境不支持数据存储。';
        actionLabel = '去设置';
        action = function () { app.switchView('settings', { push: true }); };
      } else if (currentStorage.needsPermission) {
        label = '需要重新授权数据文件夹，保存前请完成授权。';
        actionLabel = '重新授权';
        action = authorizeStorage;
      } else if (currentStorage.needsPick) {
        label = currentStorage.warning || (currentStorage.backend === 'wta'
          ? '尚未选择安卓数据文件夹。请先选择文件夹后保存。'
          : '尚未选择数据文件夹。请先选择文件夹后保存。');
        actionLabel = '选择文件夹';
        action = authorizeStorage;
      } else if (!currentStorage.ready) {
        label = currentStorage.error || '数据存储尚未就绪。';
        actionLabel = currentStorage.backend === 'opfs' ? '去设置' : '检查存储';
        action = currentStorage.backend === 'opfs'
          ? function () { app.switchView('settings', { push: true }); }
          : authorizeStorage;
      } else if (
        (currentStorage.backend === 'opfs' || currentStorage.backend === 'idb' || currentStorage.backend === 'local') &&
        currentStorage.warning
      ) {
        label = currentStorage.warning;
        actionLabel = '设置';
        action = function () { app.switchView('settings', { push: true }); };
      } else if (!currentStorage.writable) {
        label = '数据文件夹没有写入权限，请重新选择可写文件夹。';
        actionLabel = '重新选择';
        action = authorizeStorage;
      }
      if (!label) return null;
      var note = UI.el('div', { class: 'note note-storage' }, [
        UI.el('span', { class: 'note-icon' }, UI.icon('folder')),
        UI.el('div', { class: 'note-body' }, [
          UI.el('p', { class: 'note-text', text: label })
        ])
      ]);
      if (actionLabel && action) {
        var button = UI.el('button', { class: 'note-action', type: 'button', text: actionLabel });
        button.addEventListener('click', function () { action(); });
        note.querySelector('.note-body').appendChild(button);
      }
      return note;
    }

    async function authorizeStorage() {
      if (app.getTimer() && app.getStorage().needsPick) {
        await UI.alert('计时进行中', '请先结束当前计时，再切换数据文件夹。');
        return;
      }
      var result = await TL.storage.ensureReady({ interactive: true });
      if (!result.ok) {
        UI.showToast(result.message || '未能获得数据文件夹权限', { type: 'error' });
        return;
      }
      app.refreshStorageStatus();
      app.refreshPendingBanners();
      await app.openDate(date, { push: false });
      UI.showToast('数据文件夹已就绪', { type: 'success' });
    }

    function renderNotes() {
      if (!notesEl) return;
      UI.clear(notesEl);
      var current = app.getDraft();
      var items = [];
      var storage = storageNote();
      if (storage) items.push(storage);

      if (current && current.readError) {
        var readNote = UI.el('div', { class: 'note note-error' }, [
          UI.el('span', { class: 'note-icon' }, UI.icon('alert')),
          UI.el('div', { class: 'note-body' }, [
            UI.el('p', { class: 'note-text', text: '读取每日文件失败：' + current.readError + '。当前页面内容不会被覆盖，保存前会再次检查文件。' }),
            (function () {
              var button = UI.el('button', { class: 'note-action', type: 'button', text: '重新读取' });
              button.addEventListener('click', function () { app.openDate(date, { push: false }); });
              return button;
            })()
          ])
        ]);
        items.push(readNote);
      }

      if (current && current.externalConflict) {
        items.push(
          UI.el('div', { class: 'note note-warning' }, [
            UI.el('span', { class: 'note-icon' }, UI.icon('alert')),
            UI.el('div', { class: 'note-body' }, [
              UI.el('p', {
                class: 'note-text',
                text: current.externalConflict === 'deleted'
                  ? '每日文件已在外部被删除。保存前会提示你选择重新读取或保留当前编辑。'
                  : '每日文件已在外部修改。保存前会提示你选择重新读取或保留当前编辑。'
              })
            ])
          ])
        );
      }

      if (current && current.parseWarning) {
        var parseNote = UI.el('div', { class: 'note note-warning' }, [
          UI.el('span', { class: 'note-icon' }, UI.icon('alert')),
          UI.el('div', { class: 'note-body' }, [
            UI.el('p', { class: 'note-text', text: '文件包含无法识别的内容。保存时会按标准格式重写，需再次确认。' })
          ])
        ]);
        if (current.parseMessages && current.parseMessages.length) {
          var detailButton = UI.el('button', { class: 'note-action', type: 'button', text: '详情' });
          detailButton.addEventListener('click', function () {
            UI.showModal({
              title: '文件解析提示',
              message: '以下内容无法完整识别：',
              details: current.parseMessages,
              actions: [{ label: '知道了', value: true, style: 'primary' }]
            });
          });
          parseNote.querySelector('.note-body').appendChild(detailButton);
        }
        items.push(parseNote);
      }

      if (current && current.uidPending) {
        items.push(
          UI.el('div', { class: 'note note-info' }, [
            UI.el('span', { class: 'note-icon' }, UI.icon('clock')),
            UI.el('div', { class: 'note-body' }, [
              UI.el('p', { class: 'note-text', text: '文件缺少 UID，已按本次读取时间补生成，将在下一次手动保存时写回。' })
            ])
          ])
        );
      }

      if (current && current.truncatedPending) {
        items.push(
          UI.el('div', { class: 'note note-warning' }, [
            UI.el('span', { class: 'note-icon' }, UI.icon('timer')),
            UI.el('div', { class: 'note-body' }, [
              UI.el('p', { class: 'note-text', text: '该日期有计时跨午夜截断形成的条目，尚未写入每日文件。' })
            ])
          ])
        );
      }

      items.forEach(function (item) { notesEl.appendChild(item); });
    }

    function dateBar() {
      var prev = UI.el('button', {
        class: 'icon-button date-arrow',
        type: 'button',
        attrs: { 'aria-label': '前一天' }
      }, UI.icon('chevronLeft'));
      prev.addEventListener('click', function () { app.stepDate(-1); });

      var next = UI.el('button', {
        class: 'icon-button date-arrow',
        type: 'button',
        attrs: { 'aria-label': '后一天' }
      }, UI.icon('chevronRight'));
      next.addEventListener('click', function () { app.stepDate(1); });

      var dateDisplay = UI.el('button', {
        class: 'date-display',
        type: 'button',
        title: '点击返回今天'
      }, [
        UI.el('span', { class: 'date-main', text: D.formatDateCN(date) }),
        date === today ? UI.el('span', { class: 'today-pill', text: '今天' }) : null
      ]);
      dateDisplay.addEventListener('click', function () {
        if (date !== app.getTodayDate()) app.goToday();
      });

      return UI.el('div', { class: 'date-bar' }, [
        UI.el('div', { class: 'date-nav' }, [prev, dateDisplay, next])
      ]);
    }

    function buildScheduleField(label, key) {
      var current = app.getDraft();
      var input = UI.el('input', {
        class: 'metric-value schedule-time-input',
        type: 'time',
        step: '300',
        value: current[key] || '',
        attrs: { 'aria-label': label + '时间', title: '点击修改' + label + '时间' }
      });
      function syncEmpty() {
        input.classList.toggle('is-empty', !input.value);
      }
      syncEmpty();
      input.addEventListener('change', function () {
        var latest = app.getDraft();
        var previous = latest[key] || '';
        var raw = input.value;
        var normalized = raw ? U.normalizeTime(raw) : '';
        if (raw && !normalized) {
          UI.showToast(label + '时间格式不合法', { type: 'error' });
          input.value = previous;
          syncEmpty();
          return;
        }
        if (normalized !== raw) input.value = normalized;
        syncEmpty();
        if (previous === normalized) return;
        app.updateDraft(function (target) { target[key] = normalized; });
        renderDistribution();
        refreshSaveButton();
      });
      var card = UI.el('div', { class: 'metric-card schedule-card', title: '点击修改' + label + '时间' }, [
        UI.el('span', { class: 'metric-label', text: label }),
        input
      ]);
      card.addEventListener('click', function (event) {
        if (event.target === input) return;
        input.focus();
        if (typeof input.showPicker === 'function') {
          try {
            input.showPicker();
          } catch (error) {}
        }
      });
      return card;
    }

    function buildScheduleSection() {
      return UI.el('section', { class: 'record-section schedule-section' }, [
        UI.el('div', { class: 'schedule-cards' }, [
          buildScheduleField('起床', 'wake'),
          buildScheduleField('入睡', 'sleep')
        ]),
        UI.el('p', { class: 'schedule-hint', text: '精确到 5 分钟' })
      ]);
    }

    function computeDistribution(current) {
      var entries = (current.entries || []).filter(isActiveEntry);
      var recorded = 0;
      entries.forEach(function (entry) {
        recorded += Math.max(0, M.entryMinutes(entry));
      });
      var wakeM = U.timeToMinutes(current.wake);
      var sleepM = U.timeToMinutes(current.sleep);
      var span = null;
      if (wakeM !== null) {
        if (current.sleep) {
          if (sleepM !== null && sleepM >= wakeM) span = sleepM - wakeM;
        } else {
          span = Math.max(0, currentMinuteOfDay() - wakeM);
        }
      }
      var unrecorded = span !== null ? Math.max(0, span - recorded) : null;
      var total = span !== null ? Math.max(span, recorded) : recorded;
      var groups = M.groupEntries(entries)
        .filter(function (group) { return group.minutes > 0; })
        .sort(function (a, b) {
          if (b.minutes !== a.minutes) return b.minutes - a.minutes;
          return String(a.category).localeCompare(String(b.category), 'zh-CN');
        });
      return {
        entries: entries,
        recorded: recorded,
        groups: groups,
        hasTimeData: !!(current.wake || current.sleep || entries.length),
        span: span,
        unrecorded: unrecorded,
        total: total
      };
    }

    function renderDistribution() {
      if (!distributionChartEl) return;
      var current = app.getDraft();
      if (!current) return;
      var stats = computeDistribution(current);
      nowKey = String(currentMinuteOfDay());
      if (distributionTotalEl) {
        distributionTotalEl.textContent = '累计 ' + formatTotalSummary(stats.total);
      }
      var items = stats.groups.map(function (group) {
        return {
          name: group.category,
          minutes: group.minutes,
          color: app.getCategoryColor(group.category)
        };
      });
      if (stats.unrecorded !== null && stats.unrecorded > 0) {
        items.push({
          name: '未记录',
          minutes: stats.unrecorded,
          color: cssVar('--chart-unrecorded', '#d4d4d0')
        });
      }
      if (pinnedName && !items.some(function (item) { return item.name === pinnedName; })) {
        pinnedName = null;
      }
      var emptyText = stats.hasTimeData ? '暂无记录时长。' : '还没有时间记录。';
      TL.charts.donut(distributionChartEl, {
        items: items,
        centerLabel: '',
        centerValue: formatCenterDuration(stats.total),
        emptyText: emptyText,
        ariaLabel: D.formatShortDateCN(date, true) + ' 时间分布',
        legendMode: 'list'
      }, {
        pinnedName: pinnedName,
        formatDuration: formatLegendDuration,
        onPin: function (name) { pinnedName = name; }
      });
      if (distributionFootnoteEl) {
        var timerActive = !!app.getTimer();
        distributionFootnoteEl.textContent = timerActive ? '运行中的计时单独显示，结束后才计入统计。' : '';
        distributionFootnoteEl.style.display = timerActive ? '' : 'none';
      }
    }

    function buildDistributionSection() {
      distributionTotalEl = UI.el('span', { class: 'record-total' });
      distributionChartEl = UI.el('div', { class: 'chart-container distribution-chart' });
      distributionFootnoteEl = UI.el('p', { class: 'summary-footnote distribution-footnote' });
      return UI.el('section', { class: 'record-section distribution-section' }, [
        UI.el('div', { class: 'record-section-head' }, [
          UI.el('h2', { class: 'record-section-title', text: '时间分布' }),
          distributionTotalEl
        ]),
        distributionChartEl,
        distributionFootnoteEl
      ]);
    }

    function buildDiarySection() {
      var current = app.getDraft();
      diaryCountEl = UI.el('span', { class: 'diary-count', text: countChars(current.diary) + ' 字' });
      var textarea = UI.el('textarea', {
        class: 'input textarea diary-input record-diary-input',
        rows: 3,
        placeholder: '今天发生了什么？',
        value: current.diary || '',
        attrs: { 'aria-label': '日记' }
      });
      textarea.addEventListener('input', function () {
        var value = textarea.value;
        app.updateDraft(function (target) { target.diary = value; });
        if (diaryCountEl) diaryCountEl.textContent = countChars(value) + ' 字';
        refreshSaveButton();
      });
      return UI.el('section', { class: 'record-section diary-section' }, [
        UI.el('div', { class: 'record-section-head' }, [
          UI.el('h2', { class: 'record-section-title', text: '日记' }),
          diaryCountEl
        ]),
        textarea
      ]);
    }

    function updateSortButton() {
      var current = SORT_OPTIONS.filter(function (item) { return item.value === sortMode; })[0] || SORT_OPTIONS[0];
      if (sortButton) {
        sortButton.title = '排序方式：' + current.label;
        sortButton.setAttribute('aria-label', '排序方式：' + current.label);
      }
      sortOptionButtons.forEach(function (item) {
        var active = item.value === sortMode;
        item.el.classList.toggle('is-active', active);
        item.el.setAttribute('aria-checked', active ? 'true' : 'false');
        item.checkEl.style.visibility = active ? 'visible' : 'hidden';
      });
    }

    function openSortMenu() {
      if (!sortMenu) return;
      sortMenu.classList.add('is-open');
      if (sortButton) sortButton.setAttribute('aria-expanded', 'true');
    }

    function closeSortMenu() {
      if (!sortMenu) return;
      sortMenu.classList.remove('is-open');
      if (sortButton) sortButton.setAttribute('aria-expanded', 'false');
    }

    function onDocPointer(event) {
      if (!sortMenu || !sortMenu.classList.contains('is-open')) return;
      if (activityActionsEl && activityActionsEl.contains(event.target)) return;
      closeSortMenu();
    }

    function onDocKeydown(event) {
      if (event.key !== 'Escape') return;
      if (sortMenu && sortMenu.classList.contains('is-open')) {
        closeSortMenu();
        if (sortButton) sortButton.focus();
      }
    }

    function buildSortMenu() {
      sortOptionButtons = [];
      var menu = UI.el('div', {
        class: 'sort-menu',
        attrs: { role: 'menu', 'aria-label': '活动记录排序' }
      });
      SORT_OPTIONS.forEach(function (option) {
        var checkEl = UI.el('span', { class: 'sort-check' }, UI.icon('check'));
        var button = UI.el('button', {
          class: 'sort-option',
          type: 'button',
          attrs: { role: 'menuitemradio', 'aria-checked': 'false' }
        }, [
          UI.el('span', { text: option.label }),
          checkEl
        ]);
        button.addEventListener('click', function () {
          sortMode = option.value;
          if (Store && typeof Store.saveRecordSort === 'function') Store.saveRecordSort(sortMode);
          updateSortButton();
          closeSortMenu();
          renderEntries();
        });
        menu.appendChild(button);
        sortOptionButtons.push({ value: option.value, el: button, checkEl: checkEl });
      });
      return menu;
    }

    function sortedActiveEntries(current) {
      var list = [];
      (current.entries || []).forEach(function (entry, index) {
        if (isActiveEntry(entry)) list.push({ entry: entry, index: index });
      });
      list.sort(function (a, b) {
        var cmp = compareEntries(sortMode, a.entry, b.entry);
        return cmp !== 0 ? cmp : a.index - b.index;
      });
      return list;
    }

    function renderEntries() {
      if (!activityListEl) return;
      UI.clear(activityListEl);
      var current = app.getDraft();
      var items = sortedActiveEntries(current);
      if (!items.length) {
        activityListEl.appendChild(UI.el('div', {
          class: 'activity-empty',
          text: '还没有活动记录，点击右上角 + 添加。'
        }));
        return;
      }
      items.forEach(function (item) {
        var entry = item.entry;
        var category = U.trimOrEmpty(entry.category);
        var color = category
          ? app.getCategoryColor(entry.category)
          : cssVar('--muted-2', '#b8b8b4');
        var title = U.trimOrEmpty(entry.description) || category || '未填写活动内容';
        var metaChildren = [];
        if (category && category !== title) {
          metaChildren.push(
            UI.el('span', { class: 'activity-category' }, [
              UI.el('span', { class: 'activity-category-dot', style: { background: color } }),
              UI.el('span', { class: 'activity-category-name', text: category })
            ])
          );
        }
        metaChildren.push(UI.el('span', { class: 'activity-time', text: entryTimeLabel(entry) }));
        var row = UI.el('button', {
          class: 'activity-row',
          type: 'button',
          title: '点击编辑',
          attrs: { 'aria-label': '编辑活动记录 ' + title + (category ? '（' + category + '）' : '') }
        }, [
          UI.el('span', { class: 'activity-bar', style: { background: color } }),
          UI.el('span', { class: 'activity-main' }, [
            UI.el('span', { class: 'activity-title', text: title }),
            UI.el('span', { class: 'activity-meta' }, metaChildren)
          ]),
          UI.el('span', { class: 'activity-duration', text: entryDurationText(entry) })
        ]);
        row.addEventListener('click', function () { openEntryDialog(entry); });
        activityListEl.appendChild(row);
      });
    }

    async function handleDeleteEntry(entry) {
      var title = U.trimOrEmpty(entry.description) || U.trimOrEmpty(entry.category) || '该记录';
      var timeLabel = entry.start || entry.end ? '（' + entryTimeLabel(entry) + '）' : '';
      var confirmed = await UI.confirm({
        title: '删除活动记录',
        message: '确定删除「' + title + '」' + timeLabel + ' 吗？删除后不会自动写入每日文件。',
        confirmLabel: '删除',
        danger: true
      });
      if (!confirmed || destroyed) return;
      var latest = app.getDraft();
      if (!latest) return;
      latest.entries = latest.entries.filter(function (candidate) {
        return candidate.id !== entry.id;
      });
      if (latest.truncatedPending) {
        latest.truncatedPending = latest.entries.some(function (candidate) {
          return candidate.source === 'timer' && candidate.truncated;
        });
      }
      app.updateDraft(function () {});
      renderEntries();
      renderDistribution();
      refreshSaveButton();
      renderNotes();
      app.refreshPendingBanners();
    }

    function openEntryDialog(entry) {
      var isEdit = !!entry;
      var currentDraft = app.getDraft();
      var existing = isEdit ? findEntryById(currentDraft.entries, entry.id) : null;
      if (isEdit && !existing) return;
      var base = existing || { category: '', start: '', end: '', description: '' };
      var isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

      var descInput = UI.el('input', {
        class: 'record-input entry-desc-input',
        type: 'text',
        placeholder: '活动内容',
        maxlength: 120,
        autocomplete: 'off',
        value: base.description || '',
        attrs: { 'aria-label': '活动内容' }
      });
      var categoryInput = UI.el('input', {
        class: 'record-input',
        type: 'text',
        placeholder: '选择或输入分类',
        maxlength: 24,
        autocomplete: 'off',
        value: base.category || '',
        attrs: { 'aria-label': '分类' }
      });
      var chipsWrap = UI.el('div', { class: 'record-chips' });
      var startInput = UI.el('input', {
        class: 'record-input entry-time-input',
        type: 'time',
        step: '300',
        value: base.start || '',
        attrs: { 'aria-label': '开始时间' }
      });
      var endInput = UI.el('input', {
        class: 'record-input entry-time-input',
        type: 'time',
        step: '300',
        value: base.end || '',
        attrs: { 'aria-label': '结束时间' }
      });

      function refreshChipSelection() {
        var selected = U.trimOrEmpty(categoryInput.value);
        var chips = chipsWrap.querySelectorAll('.record-chip');
        for (var i = 0; i < chips.length; i += 1) {
          var active = chips[i].dataset.category === selected;
          chips[i].classList.toggle('is-selected', active);
          chips[i].setAttribute('aria-pressed', active ? 'true' : 'false');
        }
      }

      function buildChips() {
        UI.clear(chipsWrap);
        var list = (app.getSettings().categories || []).map(function (category) {
          return { name: category.name, color: category.color };
        });
        var initial = U.trimOrEmpty(base.category);
        if (initial && !list.some(function (item) { return item.name === initial; })) {
          list.push({ name: initial, color: app.getCategoryColor(initial) });
        }
        list.forEach(function (item) {
          var chip = UI.el('button', {
            class: 'record-chip',
            type: 'button',
            dataset: { category: item.name },
            attrs: { 'aria-pressed': 'false' }
          }, [
            UI.el('span', { class: 'record-chip-dot', style: { background: item.color || app.getCategoryColor(item.name) } }),
            UI.el('span', { text: item.name })
          ]);
          chip.addEventListener('click', function () {
            categoryInput.value = item.name;
            refreshChipSelection();
          });
          chipsWrap.appendChild(chip);
        });
        refreshChipSelection();
      }

      categoryInput.addEventListener('input', refreshChipSelection);
      buildChips();

      function bindTimeInput(input, label) {
        input.addEventListener('change', function () {
          if (!input.value) return;
          var normalized = U.normalizeTime(input.value);
          if (!normalized) {
            UI.setDialogError(label + '时间格式不合法');
            return;
          }
          input.value = normalized;
        });
      }
      bindTimeInput(startInput, '开始');
      bindTimeInput(endInput, '结束');

      function commitEntry() {
        var description = String(descInput.value || '').replace(/[\r\n]+/g, ' ').trim();
        var category = U.trimOrEmpty(categoryInput.value).replace(/[\r\n]+/g, ' ');
        var startRaw = startInput.value;
        var endRaw = endInput.value;
        var start = startRaw ? U.normalizeTime(startRaw) : '';
        var end = endRaw ? U.normalizeTime(endRaw) : '';
        if (startRaw && !start) {
          UI.setDialogError('开始时间格式不合法');
          return false;
        }
        if (endRaw && !end) {
          UI.setDialogError('结束时间格式不合法');
          return false;
        }
        if (!description && !category && !start && !end) {
          UI.setDialogError(isEdit ? '请填写内容，或使用删除按钮移除该记录。' : '请填写活动内容、分类或时间。');
          return false;
        }
        var latest = app.getDraft();
        if (!isEdit) {
          if (category) {
            var ensured = app.ensureCategory(category);
            if (ensured && ensured.added) {
              UI.showToast('已添加分类「' + category + '」', { type: 'info' });
            }
          }
          latest.entries.push({
            id: U.uuid(),
            category: category,
            start: start,
            end: end,
            description: description
          });
          app.updateDraft(function () {});
          return true;
        }
        var target = findEntryById(latest.entries, entry.id);
        if (!target) return true;
        var changed = target.category !== category ||
          target.start !== start ||
          target.end !== end ||
          target.description !== description;
        if (!changed) return true;
        if (category && category !== target.category) {
          var result = app.ensureCategory(category);
          if (result && result.added) {
            UI.showToast('已添加分类「' + category + '」', { type: 'info' });
          }
        }
        target.category = category;
        target.start = start;
        target.end = end;
        target.description = description;
        app.updateDraft(function () {});
        return true;
      }

      var timeRow = UI.el('div', { class: 'entry-time-row' }, [
        UI.el('label', { class: 'entry-time-field' }, [
          UI.el('span', { class: 'record-label', text: '开始时间' }),
          startInput
        ]),
        UI.el('span', { class: 'entry-time-sep', text: '~' }),
        UI.el('label', { class: 'entry-time-field' }, [
          UI.el('span', { class: 'record-label', text: '结束时间' }),
          endInput
        ])
      ]);

      var form = UI.el('div', { class: 'record-form entry-form' }, [
        UI.el('span', { class: 'record-label', text: '活动内容' }),
        descInput,
        UI.el('span', { class: 'record-label', text: '分类' }),
        categoryInput,
        chipsWrap,
        timeRow
      ]);

      function submitOnEnter(event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        var primary = document.querySelector('#app-dialog .dialog-actions .button-primary');
        if (primary && !primary.disabled) primary.click();
      }
      descInput.addEventListener('keydown', submitOnEnter);
      categoryInput.addEventListener('keydown', submitOnEnter);

      var actions = [
        { label: '取消', value: null, style: 'secondary' }
      ];
      if (isEdit) {
        actions.push({ label: '删除', value: 'delete', style: 'danger' });
      }
      actions.push({
        label: isEdit ? '保存' : '添加',
        value: 'ok',
        style: 'primary',
        onClick: commitEntry
      });

      UI.showModal({
        title: isEdit ? '编辑活动记录' : '添加活动记录',
        className: 'dialog-record dialog-entry',
        content: form,
        dismissible: true,
        actions: actions,
        onOpen: function () {
          if (isCoarse) return;
          setTimeout(function () {
            if (descInput && descInput.focus) descInput.focus();
          }, 30);
        }
      }).then(function (result) {
        if (result === 'ok') {
          renderEntries();
          renderDistribution();
          refreshSaveButton();
        } else if (result === 'delete') {
          handleDeleteEntry(entry);
        }
      });
    }

    function buildActivitySection() {
      var addButton = UI.el('button', {
        class: 'record-icon-button is-primary',
        type: 'button',
        title: '添加活动记录',
        attrs: { 'aria-label': '添加活动记录' }
      }, UI.icon('plus'));
      addButton.addEventListener('click', function () { openEntryDialog(null); });

      sortButton = UI.el('button', {
        class: 'record-icon-button',
        type: 'button',
        attrs: { 'aria-label': '排序方式', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }
      }, UI.icon('sort'));
      sortButton.addEventListener('click', function (event) {
        event.stopPropagation();
        if (sortMenu.classList.contains('is-open')) closeSortMenu();
        else openSortMenu();
      });

      sortMenu = buildSortMenu();
      activityActionsEl = UI.el('div', { class: 'activity-actions' }, [
        sortButton,
        addButton,
        sortMenu
      ]);
      activityListEl = UI.el('div', { class: 'activity-list' });
      updateSortButton();
      renderEntries();
      return UI.el('section', { class: 'record-section activity-section' }, [
        UI.el('div', { class: 'record-section-head' }, [
          UI.el('h2', { class: 'record-section-title', text: '活动记录' }),
          activityActionsEl
        ]),
        activityListEl
      ]);
    }

    function isSavedDraft(current) {
      return !!current &&
        !current.dirty &&
        !!current.fileExisted &&
        !current.externalConflict &&
        !current.truncatedPending &&
        !current.readError;
    }

    function refreshSaveButton() {
      if (!saveButton) return;
      var current = app.getDraft();
      var saved = isSavedDraft(current);
      var label = saved ? '已保存' : '保存';
      UI.clear(saveButton);
      saveButton.classList.toggle('is-saved', saved);
      saveButton.classList.toggle('is-unsaved', !saved);
      saveButton.setAttribute('aria-label', saved ? '已保存，点击重新保存' : '保存');
      saveButton.title = app.getTimer()
        ? '计时中，保存会被阻止'
        : saved
          ? '当前内容已保存，点击可重新保存'
          : '保存到每日 Markdown 文件';
      if (saved) saveButton.appendChild(UI.icon('check', 'record-save-icon'));
      saveButton.appendChild(UI.el('span', { class: 'record-save-label', text: label }));
    }

    async function handleSaveClick() {
      var current = app.getDraft();
      if (isSavedDraft(current)) {
        var confirmed = await UI.confirm({
          title: '重新保存',
          message: '当前内容与已保存的每日文件一致，是否重新保存？',
          confirmLabel: '重新保存'
        });
        if (!confirmed || destroyed) return;
      }
      app.saveCurrent();
    }

    function buildSaveBar() {
      saveButton = UI.el('button', {
        class: 'record-save-button is-unsaved',
        type: 'button'
      });
      saveButton.addEventListener('click', handleSaveClick);
      return UI.el('div', { class: 'record-savebar' }, [saveButton]);
    }

    // 组装
    view.appendChild(dateBar());
    notesEl = UI.el('div', { class: 'today-notes' });
    view.appendChild(notesEl);
    renderNotes();
    view.appendChild(buildScheduleSection());
    view.appendChild(buildDistributionSection());
    view.appendChild(buildDiarySection());
    view.appendChild(buildActivitySection());

    rootEl.appendChild(view);

    saveBarEl = buildSaveBar();
    document.body.appendChild(saveBarEl);
    document.body.classList.add('has-record-savebar');
    document.addEventListener('pointerdown', onDocPointer, true);
    document.addEventListener('keydown', onDocKeydown, true);
    renderDistribution();
    refreshSaveButton();

    return {
      destroy: function () {
        destroyed = true;
        document.removeEventListener('pointerdown', onDocPointer, true);
        document.removeEventListener('keydown', onDocKeydown, true);
        if (distributionChartEl && TL.charts && typeof TL.charts.cleanup === 'function') {
          try {
            TL.charts.cleanup(distributionChartEl);
          } catch (error) {}
        }
        distributionChartEl = null;
        if (saveBarEl && saveBarEl.parentNode) saveBarEl.parentNode.removeChild(saveBarEl);
        saveBarEl = null;
        document.body.classList.remove('has-record-savebar');
      },
      onTimerTick: function () {
        if (destroyed) return;
        var current = app.getDraft();
        if (!current) return;
        if (date === app.getTodayDate() && current.wake && !current.sleep) {
          var nextKey = String(currentMinuteOfDay());
          if (nextKey !== nowKey) renderDistribution();
        }
      },
      onThemeChange: function () {
        if (destroyed) return;
        renderDistribution();
      },
      onSettingsChange: function () {
        if (destroyed) return;
        renderEntries();
        renderDistribution();
      },
      onResize: function () {}
    };
  }

  TL.views.today = { mount: todayView };
})(typeof window !== 'undefined' ? window : globalThis);
