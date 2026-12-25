(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  TL.views = TL.views || {};
  var UI = TL.ui;
  var U = TL.util;
  var D = TL.dates;

  function currentRecordDate() {
    var timer = TL.app.getTimer();
    if (timer && timer.startDate && D.fromISO(timer.startDate)) return timer.startDate;
    return TL.app.getTodayDate();
  }

  function dateLabel() {
    var iso = currentRecordDate();
    var date = D.fromISO(iso);
    if (!date) return '';
    return (date.getMonth() + 1) + '月' + date.getDate() + '日 ' + D.weekdayCN(iso, true);
  }

  function timerSeconds(timer) {
    if (!timer) return 0;
    var startMinutes = U.timeToMinutes(timer.startTime);
    if (startMinutes === null) startMinutes = 0;
    var capSeconds = Math.max(0, U.TIME_MAX - startMinutes) * 60;
    var now = new Date();
    var nowDate = D.todayISO(now);
    var elapsed;
    if (Number.isFinite(timer.createdAt) && timer.startDate === nowDate) {
      elapsed = Math.floor((now.getTime() - timer.createdAt) / 1000);
    } else {
      var endMinutes = nowDate === timer.startDate
        ? Math.min(U.TIME_MAX, now.getHours() * 60 + now.getMinutes())
        : U.TIME_MAX;
      elapsed = (endMinutes - startMinutes) * 60;
    }
    return Math.max(0, Math.min(elapsed, capSeconds));
  }

  function formatClock(seconds) {
    var value = Math.max(0, Math.floor(seconds));
    var hours = Math.floor(value / 3600);
    var minutes = Math.floor((value % 3600) / 60);
    var secs = value % 60;
    return U.pad2(hours) + ':' + U.pad2(minutes) + ':' + U.pad2(secs);
  }

  function timerView(rootEl) {
    var app = TL.app;
    var timer = app.getTimer();
    var clockNode = null;
    var dateNode = null;
    var wakeInput = null;
    var sleepInput = null;
    var schedule = { wake: '', sleep: '' };
    var renderedDate = currentRecordDate();
    var scheduleTouched = false;
    var mounted = true;

    var view = UI.el('section', { class: 'view timer-view' + (timer ? ' is-running' : '') });

    function topBar() {
      dateNode = UI.el('span', { class: 'timer-date', text: dateLabel() });
      return UI.el('div', { class: 'timer-topbar' }, [dateNode]);
    }

    function center() {
      var status = UI.el('div', { class: 'timer-status' }, [
        UI.el('span', { class: 'timer-status-dot' }),
        UI.el('span', { text: timer ? '计时中' : '准备开始' })
      ]);
      clockNode = UI.el('div', {
        class: 'timer-clock',
        text: timer ? formatClock(timerSeconds(timer)) : '00:00:00'
      });
      var activity;
      if (timer) {
        activity = UI.el('button', {
          class: 'timer-activity',
          type: 'button',
          title: '修改活动内容与分类'
        }, [
          UI.el('span', { class: 'timer-activity-text', text: timer.description || timer.category }),
          UI.icon('chevronDown')
        ]);
        activity.addEventListener('click', function () { openRecordDialog(timer); });
      } else {
        activity = UI.el('div', { class: 'timer-activity is-empty' }, [
          UI.el('span', { text: '未选择活动内容' })
        ]);
      }
      return UI.el('div', { class: 'timer-center' }, [status, clockNode, activity]);
    }

    function readDraftSchedule() {
      var draft = app.getDraftForDate(renderedDate);
      if (draft) {
        schedule.wake = draft.wake || '';
        schedule.sleep = draft.sleep || '';
      }
    }

    function loadScheduleFromDraft() {
      readDraftSchedule();
      if (wakeInput) wakeInput.value = schedule.wake;
      if (sleepInput) sleepInput.value = schedule.sleep;
    }

    function commitSchedule(key, value) {
      schedule[key] = value;
      scheduleTouched = true;
      var date = renderedDate;
      var updated = app.updateDraftForDate(date, function (draft) { draft[key] = value; });
      if (!updated) {
        app.ensureDraftForDate(date).then(function () {
          if (!mounted || date !== renderedDate) return;
          app.updateDraftForDate(date, function (draft) { draft[key] = value; });
        }).catch(function () {});
      }
    }

    function scheduleField(label, key) {
      var input = UI.el('input', {
        class: 'timer-schedule-input',
        type: 'time',
        step: '300',
        value: schedule[key] || '',
        'aria-label': label + '时间'
      });
      input.addEventListener('change', function () {
        var raw = input.value;
        var normalized = raw ? U.normalizeTime(raw) : '';
        if (raw && !normalized) {
          UI.showToast(label + '格式不合法', { type: 'error' });
          input.value = schedule[key] || '';
          return;
        }
        if (normalized !== raw) input.value = normalized;
        if (schedule[key] === normalized) return;
        commitSchedule(key, normalized);
      });
      if (key === 'wake') wakeInput = input;
      else sleepInput = input;
      return UI.el('label', { class: 'timer-schedule-field' }, [
        UI.el('span', { class: 'timer-schedule-label', text: label }),
        input
      ]);
    }

    function scheduleBlock() {
      return UI.el('div', { class: 'timer-schedule' }, [
        UI.el('div', { class: 'timer-schedule-row' }, [
          scheduleField('起床', 'wake'),
          scheduleField('入睡', 'sleep')
        ])
      ]);
    }

    function action() {
      var button = UI.el('button', {
        class: 'timer-action ' + (timer ? 'is-end' : 'is-start'),
        type: 'button',
        text: timer ? '结束' : '开始'
      });
      if (timer) {
        button.addEventListener('click', function () { app.finalizeTimer({}); });
      } else {
        button.addEventListener('click', function () { openRecordDialog(null); });
      }
      return UI.el('div', { class: 'timer-actions' }, [button]);
    }

    function openRecordDialog(editing) {
      var settings = app.getSettings();
      var list = (settings.categories || []).map(function (category) {
        return { name: category.name, color: category.color };
      });
      var selected = editing ? editing.category : '';
      if (selected && !list.some(function (item) { return item.name === selected; })) {
        list.push({ name: selected, color: app.getCategoryColor(selected) });
      }
      var input = UI.el('input', {
        class: 'record-input',
        type: 'text',
        placeholder: '你要做什么?',
        maxlength: 80,
        autocomplete: 'off',
        value: editing && editing.description ? editing.description : '',
        'aria-label': '活动内容'
      });
      var chipsWrap = UI.el('div', { class: 'record-chips' });
      var confirmBtn = null;

      function refreshChips() {
        UI.clear(chipsWrap);
        list.forEach(function (item) {
          var chip = UI.el('button', {
            class: 'record-chip' + (selected === item.name ? ' is-selected' : ''),
            type: 'button',
            attrs: { 'aria-pressed': selected === item.name ? 'true' : 'false' }
          }, [
            UI.el('span', { class: 'record-chip-dot', style: { background: item.color } }),
            UI.el('span', { text: item.name })
          ]);
          chip.addEventListener('click', function () {
            selected = item.name;
            refreshChips();
            refreshConfirm();
          });
          chipsWrap.appendChild(chip);
        });
      }

      function refreshConfirm() {
        if (!confirmBtn) return;
        confirmBtn.disabled = !(U.trimOrEmpty(input.value) !== '' && !!selected);
      }

      var form = UI.el('div', { class: 'record-form' }, [
        UI.el('span', { class: 'record-label', text: '活动内容' }),
        input,
        UI.el('span', { class: 'record-label', text: '分类' }),
        chipsWrap
      ]);

      refreshChips();

      var modalPromise = UI.showModal({
        title: '记录这段时间',
        className: 'dialog-record',
        dismissible: true,
        content: form,
        onOpen: function (dialog) {
          confirmBtn = dialog.querySelector('.dialog-actions .button-primary');
          input.addEventListener('input', refreshConfirm);
          input.addEventListener('keydown', function (event) {
            if (event.key === 'Enter' && confirmBtn && !confirmBtn.disabled) {
              event.preventDefault();
              confirmBtn.click();
            }
          });
          refreshConfirm();
          setTimeout(function () {
            if (input.focus) input.focus();
          }, 0);
        },
        actions: [
          { label: '取消', value: null, style: 'secondary' },
          { label: '确定', value: 'ok', style: 'primary' }
        ]
      });

      modalPromise.then(function (value) {
        if (value !== 'ok') return;
        var payload = {
          category: selected,
          description: U.trimOrEmpty(input.value)
        };
        if (editing) {
          app.updateTimer(payload);
        } else {
          var now = new Date();
          payload.startTime = U.pad2(now.getHours()) + ':' + U.pad2(now.getMinutes());
          app.startTimer(payload);
        }
      });
    }

    readDraftSchedule();
    view.appendChild(topBar());
    view.appendChild(center());
    view.appendChild(scheduleBlock());
    view.appendChild(action());
    rootEl.appendChild(view);

    if (!app.getDraftForDate(renderedDate)) {
      app.ensureDraftForDate(renderedDate).then(function () {
        if (!mounted || scheduleTouched) return;
        loadScheduleFromDraft();
      }).catch(function () {});
    }

    function onTimerTick() {
      var currentTimer = app.getTimer();
      if (clockNode && currentTimer) {
        clockNode.textContent = formatClock(timerSeconds(currentTimer));
      }
      if (dateNode) {
        var label = dateLabel();
        if (dateNode.textContent !== label) dateNode.textContent = label;
      }
      var nextDate = currentRecordDate();
      if (nextDate !== renderedDate) {
        renderedDate = nextDate;
        scheduleTouched = false;
        loadScheduleFromDraft();
        if (!app.getDraftForDate(renderedDate)) {
          app.ensureDraftForDate(renderedDate).then(function () {
            if (!mounted || scheduleTouched || renderedDate !== nextDate) return;
            loadScheduleFromDraft();
          }).catch(function () {});
        }
      }
    }

    return {
      destroy: function () { mounted = false; },
      onTimerTick: onTimerTick,
      onThemeChange: function () {},
      onSettingsChange: function () {},
      onResize: function () {}
    };
  }

  TL.views.timer = { mount: timerView };
})(typeof window !== 'undefined' ? window : globalThis);
