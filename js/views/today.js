(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  TL.views = TL.views || {};
  var UI = TL.ui;
  var U = TL.util;
  var D = TL.dates;
  var M = TL.markdown;

  function formatDateTitle(date) {
    return D.formatDateCN(date);
  }

  function todayView(rootEl) {
    var app = TL.app;
    var draft = app.getDraft();
    var date = app.getSelectedDate();
    var today = app.getTodayDate();
    var storage = app.getStorage();
    var timer = app.getTimer();
    var elapsedNode = null;
    var entriesList = null;
    var summaryEl = null;
    var notesEl = null;
    var unsavedNode = null;
    var saveButton = null;
    var dateDisplay = null;
    var scheduleHintNode = null;
    var entryCountNode = null;

    var view = UI.el('section', { class: 'view today-view' });

    function updateSummary() {
      var current = app.getDraft();
      if (!current || !summaryEl) return;
      UI.clear(summaryEl);
      var entries = (current.entries || []).filter(function (entry) {
        return !!(U.trimOrEmpty(entry.category) || entry.start || entry.end || U.trimOrEmpty(entry.description));
      });
      if (entryCountNode) entryCountNode.textContent = String(entries.length);
      var recorded = 0;
      entries.forEach(function (entry) {
        recorded += Math.max(0, M.entryMinutes(entry));
      });
      var wakeM = U.timeToMinutes(current.wake);
      var sleepM = U.timeToMinutes(current.sleep);
      var span = wakeM !== null && sleepM !== null && sleepM >= wakeM ? sleepM - wakeM : null;
      var unrecorded = span !== null ? span - recorded : null;
      var hasTimeData = !!(current.wake || current.sleep || entries.length);
      var groups = M.groupEntries(entries);
      var maxGroup = 0;
      groups.forEach(function (group) { maxGroup = maxGroup > group.minutes ? maxGroup : group.minutes; });

      summaryEl.appendChild(UI.el('div', { class: 'card-heading' }, [
        UI.el('div', { class: 'card-title' }, [
          UI.el('span', { class: 'card-icon' }, UI.icon('review')),
          UI.el('h2', { text: '当日概览' })
        ])
      ]));

      if (!hasTimeData) {
        summaryEl.appendChild(
          UI.el('p', { class: 'summary-empty', text: current.diary ? '仅有日记，不参与时间统计。' : '今天还没有时间记录。' })
        );
        return;
      }

      var stats = UI.el('div', { class: 'summary-stats' });
      function stat(label, value, hint, tone) {
        stats.appendChild(UI.el('div', { class: 'summary-stat' + (tone ? ' summary-' + tone : '') }, [
          UI.el('span', { class: 'summary-label', text: label }),
          UI.el('strong', { class: 'summary-value', text: value }),
          hint ? UI.el('span', { class: 'summary-hint', text: hint }) : null
        ]));
      }
      stat('记录总时长', U.formatDuration(recorded), entries.length + ' 条');
      stat('起床至入睡', span !== null ? U.formatDuration(span) : '—', span === null ? '作息不完整或时间无效' : '');
      var unrecordedText = unrecorded !== null && unrecorded >= 0 ? U.formatDuration(unrecorded) : '—';
      var unrecordedHint = unrecorded !== null && unrecorded < 0 ? '记录时长已超过作息跨度' : '';
      stat('未记录', unrecordedText, unrecordedHint, unrecorded !== null && unrecorded < 0 ? 'danger' : '');
      stat('分类数', String(groups.filter(function (group) { return group.minutes > 0; }).length), '');

      summaryEl.appendChild(stats);

      if (groups.length) {
        var list = UI.el('div', { class: 'category-summary' });
        groups.forEach(function (group) {
          var row = UI.el('div', { class: 'category-row' });
          row.appendChild(UI.el('span', { class: 'category-dot', style: { background: app.getCategoryColor(group.category) } }));
          row.appendChild(UI.el('span', { class: 'category-name', text: group.category }));
          row.appendChild(UI.el('span', { class: 'category-time', text: U.formatDuration(group.minutes) }));
          var bar = UI.el('span', { class: 'category-bar' });
          var fill = UI.el('span', {
            class: 'category-bar-fill',
            style: {
              width: (maxGroup > 0 ? Math.max(2, Math.round((group.minutes / maxGroup) * 100)) : 0) + '%',
              background: app.getCategoryColor(group.category)
            }
          });
          bar.appendChild(fill);
          row.appendChild(bar);
          list.appendChild(row);
        });
        summaryEl.appendChild(list);
      }

      if (app.getTimer()) {
        summaryEl.appendChild(
          UI.el('p', { class: 'summary-footnote', text: '运行中的计时单独显示，结束后才计入统计。' })
        );
      }
    }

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
        'aria-label': '前一天'
      }, UI.icon('chevronLeft'));
      prev.addEventListener('click', function () { app.stepDate(-1); });

      var next = UI.el('button', {
        class: 'icon-button date-arrow',
        type: 'button',
        'aria-label': '后一天'
      }, UI.icon('chevronRight'));
      next.addEventListener('click', function () { app.stepDate(1); });

      dateDisplay = UI.el('button', {
        class: 'date-display',
        type: 'button',
        title: '点击返回今天'
      }, [
        UI.el('span', { class: 'date-main', text: formatDateTitle(date) }),
        date === today ? UI.el('span', { class: 'today-pill', text: '今天' }) : null
      ]);
      dateDisplay.addEventListener('click', function () {
        if (date !== app.getTodayDate()) app.goToday();
      });

      unsavedNode = UI.el('span', { class: 'unsaved-badge', text: draft && draft.dirty ? '未保存' : '' });
      if (draft && draft.dirty) unsavedNode.classList.add('is-visible');
      saveButton = UI.el('button', { class: 'button button-primary save-button', type: 'button' }, [
        UI.icon('save'),
        UI.el('span', { text: '保存' })
      ]);
      saveButton.addEventListener('click', function () { app.saveCurrent(); });

      return UI.el('div', { class: 'date-bar' }, [
        UI.el('div', { class: 'date-nav' }, [prev, dateDisplay, next]),
        UI.el('div', { class: 'save-area' }, [unsavedNode, saveButton])
      ]);
    }

    function scheduleCard() {
      var current = app.getDraft();
      var card = UI.el('section', { class: 'card schedule-card' });
      card.appendChild(
        UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon' }, UI.icon('clock')),
            UI.el('h2', { text: '作息' })
          ]),
          UI.el('span', { class: 'card-subtitle', text: '精确到 5 分钟' })
        ])
      );
      var grid = UI.el('div', { class: 'schedule-grid' });
      function field(label, key, value) {
        var input = UI.el('input', {
          type: 'time',
          step: '300',
          value: value || '',
          class: 'input time-input',
          'aria-label': label
        });
        input.addEventListener('change', function () {
          var normalized = input.value ? U.normalizeTime(input.value) : '';
          if (input.value && !normalized) {
            UI.showToast(label + '格式不合法', { type: 'error' });
            input.value = value || '';
            return;
          }
          if (normalized !== input.value) input.value = normalized;
          if (current[key] === normalized) return;
          app.updateDraft(function (target) { target[key] = normalized; });
          refreshMeta();
        });
        var clear = UI.el('button', {
          class: 'field-clear',
          type: 'button',
          'aria-label': '清除' + label,
          title: '清除'
        }, UI.icon('close'));
        clear.addEventListener('click', function () {
          if (!input.value) return;
          input.value = '';
          app.updateDraft(function (target) { target[key] = ''; });
          refreshMeta();
        });
        return UI.el('label', { class: 'field' }, [
          UI.el('span', { class: 'field-label', text: label }),
          UI.el('span', { class: 'time-wrap' }, [input, clear])
        ]);
      }
      grid.appendChild(field('起床', 'wake', current.wake));
      grid.appendChild(field('入睡', 'sleep', current.sleep));
      card.appendChild(grid);
      scheduleHintNode = UI.el('p', { class: 'card-hint' });
      updateScheduleHint();
      card.appendChild(scheduleHintNode);
      return card;
    }

    function updateScheduleHint() {
      if (!scheduleHintNode) return;
      var current = app.getDraft();
      if (!current) return;
      var wakeM = U.timeToMinutes(current.wake);
      var sleepM = U.timeToMinutes(current.sleep);
      if (wakeM !== null && sleepM !== null && sleepM >= wakeM) {
        scheduleHintNode.textContent = '起床至入睡跨度 ' + U.formatDuration(sleepM - wakeM);
      } else if (current.wake || current.sleep) {
        scheduleHintNode.textContent = '请补全起床和入睡时间，且入睡不能早于起床。';
      } else {
        scheduleHintNode.textContent = '可以只写日记，不填写作息。';
      }
    }

    function diaryCard() {
      var current = app.getDraft();
      var card = UI.el('section', { class: 'card diary-card' });
      card.appendChild(
        UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon' }, UI.icon('leaf')),
            UI.el('h2', { text: '日记' })
          ])
        ])
      );
      var textarea = UI.el('textarea', {
        class: 'input textarea diary-input',
        rows: 6,
        placeholder: '今天想记下什么？',
        value: current.diary || ''
      });
      textarea.addEventListener('input', function () {
        app.updateDraft(function (target) { target.diary = textarea.value; });
        refreshMeta();
      });
      card.appendChild(textarea);
      card.appendChild(UI.el('p', { class: 'card-hint', text: '仅日记也可以直接保存；没有作息和时间条目的日期不参与复盘统计。' }));
      return card;
    }

    function entryDuration(entry) {
      var minutes = M.entryMinutes(entry);
      if (U.timeToMinutes(entry.start) === null || U.timeToMinutes(entry.end) === null) return '—';
      if (U.timeToMinutes(entry.end) < U.timeToMinutes(entry.start)) return '—';
      return U.formatDuration(minutes);
    }

    function updateEntryRow(row, entry) {
      if (!row) return;
      row.durationNode.textContent = entryDuration(entry);
      row.dot.style.background = app.getCategoryColor(entry.category);
    }

    function buildEntryRow(entry, index) {
      var row = UI.el('div', { class: 'entry-row', dataset: { index: String(index) } });
      var dot = UI.el('span', { class: 'category-dot entry-dot', style: { background: app.getCategoryColor(entry.category) } });

      var categoryInput = UI.el('input', {
        class: 'input entry-category',
        type: 'text',
        placeholder: '分类',
        value: entry.category || '',
        autocomplete: 'off',
        'aria-label': '分类'
      });
      categoryInput.addEventListener('input', function () {
        entry.category = categoryInput.value;
        row.dot.style.background = app.getCategoryColor(entry.category);
        app.updateDraft(function (target) { target.entries[index].category = categoryInput.value; });
        refreshMeta();
      });
      categoryInput.addEventListener('change', function () { commitCategory(); });
      categoryInput.addEventListener('blur', function () { commitCategory(); });
      categoryInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          event.preventDefault();
          categoryInput.blur();
        }
      });

      function commitCategory() {
        var name = U.trimOrEmpty(categoryInput.value);
        if (!name) return;
        if (name !== categoryInput.value) categoryInput.value = name;
        var result = app.ensureCategory(name);
        if (result && result.added) {
          UI.showToast('已添加分类「' + name + '」', { type: 'info' });
        }
        if (entry.category !== name) {
          entry.category = name;
          app.updateDraft(function (target) { target.entries[index].category = name; });
          refreshMeta();
        }
        row.dot.style.background = app.getCategoryColor(name);
      }

      var start = UI.el('input', {
        class: 'input entry-time',
        type: 'time',
        step: '300',
        value: entry.start || '',
        'aria-label': '开始时间'
      });
      var end = UI.el('input', {
        class: 'input entry-time',
        type: 'time',
        step: '300',
        value: entry.end || '',
        'aria-label': '结束时间'
      });
      function bindTime(input, key) {
        input.addEventListener('change', function () {
          var normalized = input.value ? U.normalizeTime(input.value) : '';
          if (input.value && !normalized) {
            UI.showToast('时间格式不合法', { type: 'error' });
            input.value = entry[key] || '';
            return;
          }
          if (normalized !== input.value) input.value = normalized;
          if (entry[key] === normalized) return;
          entry[key] = normalized;
          app.updateDraft(function (target) { target.entries[index][key] = normalized; });
          updateEntryRow(row, entry);
          refreshMeta();
        });
      }
      bindTime(start, 'start');
      bindTime(end, 'end');

      var desc = UI.el('input', {
        class: 'input entry-desc',
        type: 'text',
        placeholder: '任务描述',
        value: entry.description || '',
        'aria-label': '任务描述'
      });
      desc.addEventListener('input', function () {
        entry.description = desc.value;
        app.updateDraft(function (target) { target.entries[index].description = desc.value; });
        refreshMeta();
      });

      var durationNode = UI.el('span', { class: 'entry-duration', text: entryDuration(entry) });
      var remove = UI.el('button', {
        class: 'icon-button entry-delete',
        type: 'button',
        'aria-label': '删除条目',
        title: '删除条目'
      }, UI.icon('trash'));
      remove.addEventListener('click', async function () {
        var label = entry.category || '未命名分类';
        var timeLabel = (entry.start || '—') + '~' + (entry.end || '—');
        var confirmed = await UI.confirm({
          title: '删除条目',
          message: '确定删除「' + label + '」' + timeLabel + ' 吗？删除后不会自动写入每日文件。',
          confirmLabel: '删除',
          danger: true
        });
        if (!confirmed) return;
        var currentDraft = app.getDraft();
        currentDraft.entries = currentDraft.entries.filter(function (candidate) { return candidate.id !== entry.id; });
        if (currentDraft.truncatedPending) {
          currentDraft.truncatedPending = currentDraft.entries.some(function (candidate) {
            return candidate.source === 'timer' && candidate.truncated;
          });
        }
        app.updateDraft(function () {});
        renderEntries();
        refreshMeta();
        renderNotes();
        app.refreshPendingBanners();
      });

      row.appendChild(dot);
      row.appendChild(categoryInput);
      row.appendChild(start);
      row.appendChild(UI.el('span', { class: 'time-separator', text: '~' }));
      row.appendChild(end);
      row.appendChild(desc);
      row.appendChild(durationNode);
      row.appendChild(remove);
      row.durationNode = durationNode;
      row.dot = dot;
      return row;
    }

    function renderEntries() {
      if (!entriesList) return;
      UI.clear(entriesList);
      var current = app.getDraft();
      var activeCount = current.entries.filter(function (entry) {
        return !!(U.trimOrEmpty(entry.category) || entry.start || entry.end || U.trimOrEmpty(entry.description));
      }).length;
      if (entryCountNode) entryCountNode.textContent = String(activeCount);
      if (!current.entries.length) {
        entriesList.appendChild(UI.el('div', { class: 'entry-empty' }, [
          UI.el('p', { text: '还没有时间条目。可以添加条目，或只保存日记。' })
        ]));
        return;
      }
      current.entries.forEach(function (entry, index) {
        entriesList.appendChild(buildEntryRow(entry, index));
      });
    }

    function addEntry() {
      var current = app.getDraft();
      current.entries.push({
        id: U.uuid(),
        category: '',
        start: '',
        end: '',
        description: ''
      });
      renderEntries();
      var rows = entriesList.querySelectorAll('.entry-row');
      var lastRow = rows[rows.length - 1];
      if (lastRow) {
        var input = lastRow.querySelector('.entry-category');
        if (input) input.focus();
      }
      updateSummary();
    }

    function entriesCard() {
      var card = UI.el('section', { class: 'card entries-card' });
      var addButton = UI.el('button', { class: 'button button-secondary button-small', type: 'button' }, [
        UI.icon('plus'),
        UI.el('span', { text: '添加条目' })
      ]);
      addButton.addEventListener('click', addEntry);
      card.appendChild(
        UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon' }, UI.icon('today')),
            UI.el('h2', { text: '时间条目' }),
            (entryCountNode = UI.el('span', { class: 'count-badge', text: '0' }))
          ]),
          addButton
        ])
      );
      entriesList = UI.el('div', { class: 'entry-list' });
      card.appendChild(entriesList);
      renderEntries();
      card.appendChild(
        UI.el('p', { class: 'card-hint', text: '条目可先填写一部分；点击保存时统一检查缺失、重叠、跨午夜和超出作息范围。' })
      );
      return card;
    }

    function timerCard() {
      var currentTimer = app.getTimer();
      var card = UI.el('section', { class: 'card timer-card' + (currentTimer ? ' is-running' : '') });
      if (currentTimer) {
        var elapsed = U.formatDuration(app.getTimerElapsedMinutes(currentTimer));
        elapsedNode = UI.el('strong', { class: 'timer-elapsed', text: elapsed });
        var cardHead = UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon timer-icon' }, UI.icon('timer')),
            UI.el('h2', { text: '运行中的计时' })
          ]),
          UI.el('span', { class: 'timer-live-badge', text: '计时中' })
        ]);
        card.appendChild(cardHead);
        var meta = UI.el('div', { class: 'timer-meta' }, [
          UI.el('span', { class: 'category-dot', style: { background: app.getCategoryColor(currentTimer.category) } }),
          UI.el('strong', { text: currentTimer.category }),
          UI.el('span', { class: 'muted-dot', text: '·' }),
          UI.el('span', { text: '开始于 ' + D.formatDateCN(currentTimer.startDate, { withWeekday: false }) + ' ' + currentTimer.startTime })
        ]);
        card.appendChild(meta);
        if (currentTimer.description) {
          card.appendChild(UI.el('p', { class: 'timer-desc', text: currentTimer.description }));
        }
        var elapsedRow = UI.el('div', { class: 'timer-elapsed-row' }, [
          UI.el('span', { class: 'timer-elapsed-label', text: '已计时' }),
          elapsedNode
        ]);
        card.appendChild(elapsedRow);
        if (currentTimer.startDate !== date) {
          var jump = UI.el('button', { class: 'button button-secondary button-small', type: 'button', text: '前往开始日期' });
          jump.addEventListener('click', function () { app.openDate(currentTimer.startDate); });
          card.appendChild(UI.el('div', { class: 'timer-actions' }, [jump]));
        }
        var endButton = UI.el('button', { class: 'button button-danger', type: 'button' }, [
          UI.icon('stop'),
          UI.el('span', { text: '结束计时' })
        ]);
        endButton.addEventListener('click', function () {
          app.finalizeTimer({});
        });
        card.appendChild(UI.el('div', { class: 'timer-end-row' }, [
          UI.el('p', { class: 'card-hint', text: '结束后只加入本机草稿，不会自动写入每日文件。' }),
          endButton
        ]));
        return card;
      }

      card.appendChild(
        UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon' }, UI.icon('timer')),
            UI.el('h2', { text: '开始计时' })
          ]),
          UI.el('span', { class: 'card-subtitle', text: '只填分类和开始时间也可以' })
        ])
      );
      var now = new Date();
      var defaultStart = U.normalizeTime(U.pad2(now.getHours()) + ':' + U.pad2(now.getMinutes()));
      var cat = UI.el('input', {
        class: 'input timer-category',
        type: 'text',
        placeholder: '分类，例如 学习',
        autocomplete: 'off',
        'aria-label': '计时分类'
      });
      var start = UI.el('input', {
        class: 'input timer-start',
        type: 'time',
        step: '300',
        value: defaultStart,
        'aria-label': '计时开始时间'
      });
      var startTouched = false;
      start.addEventListener('input', function () { startTouched = true; });
      start.addEventListener('change', function () {
        startTouched = true;
        var normalized = start.value ? U.normalizeTime(start.value) : '';
        if (normalized) start.value = normalized;
      });
      var desc = UI.el('input', {
        class: 'input timer-desc-input',
        type: 'text',
        placeholder: '任务描述（可选）',
        'aria-label': '计时任务描述'
      });
      var startButton = UI.el('button', { class: 'button button-primary', type: 'button' }, [
        UI.icon('play'),
        UI.el('span', { text: '开始计时' })
      ]);
      startButton.addEventListener('click', async function () {
        if (!startTouched) {
          var now = new Date();
          start.value = U.normalizeTime(U.pad2(now.getHours()) + ':' + U.pad2(now.getMinutes()));
        }
        await app.startTimer({
          category: cat.value,
          startTime: start.value,
          description: desc.value
        });
      });
      var form = UI.el('div', { class: 'timer-form' }, [cat, start, desc, startButton]);
      card.appendChild(form);
      var hint = date === app.getTodayDate()
        ? '计时以设备当前时间计算，开始日期为今天；刷新或关闭页面后仍会保留。'
        : '开始计时会记录在今天（不是当前查看的日期）。';
      card.appendChild(UI.el('p', { class: 'card-hint', text: hint }));
      return card;
    }

    function refreshMeta() {
      var current = app.getDraft();
      if (unsavedNode) {
        unsavedNode.textContent = current && current.dirty ? '未保存' : '';
        unsavedNode.classList.toggle('is-visible', !!(current && current.dirty));
      }
      if (saveButton) {
        saveButton.title = app.getTimer() ? '计时中，保存会被阻止' : '保存到每日 Markdown 文件';
      }
      updateScheduleHint();
      updateSummary();
    }

    // 组装
    view.appendChild(dateBar());
    notesEl = UI.el('div', { class: 'today-notes' });
    view.appendChild(notesEl);
    renderNotes();

    var timerNode = timerCard();
    view.appendChild(timerNode);

    var grid = UI.el('div', { class: 'today-grid' });
    var main = UI.el('div', { class: 'today-main' });
    main.appendChild(scheduleCard());
    main.appendChild(diaryCard());
    main.appendChild(entriesCard());
    var side = UI.el('aside', { class: 'today-side' });
    summaryEl = UI.el('section', { class: 'card summary-card' });
    side.appendChild(summaryEl);
    grid.appendChild(main);
    grid.appendChild(side);
    view.appendChild(grid);
    refreshMeta();

    rootEl.appendChild(view);
    updateSummary();

    function onTimerTick() {
      var currentTimer = app.getTimer();
      if (elapsedNode && currentTimer) {
        elapsedNode.textContent = U.formatDuration(app.getTimerElapsedMinutes(currentTimer));
      }
    }

    return {
      destroy: function () {},
      onTimerTick: onTimerTick,
      onThemeChange: function () { updateSummary(); },
      onSettingsChange: function () {
        if (entriesList) renderEntries();
        updateSummary();
      },
      onResize: function () {}
    };
  }

  TL.views.today = { mount: todayView };
})(typeof window !== 'undefined' ? window : globalThis);