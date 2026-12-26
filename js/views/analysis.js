(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  TL.views = TL.views || {};
  var UI = TL.ui;
  var D = TL.dates;

  var SCOPE_LABELS = {
    day: '选择日期',
    week: '选择周',
    month: '选择月份',
    year: '选择年份'
  };

  var WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'];

  function pad2(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function isoWeekValue(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
    var parts = iso.split('-');
    var date = new Date(Date.UTC(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)));
    var day = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - day);
    var yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    var week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
    return date.getUTCFullYear() + '-W' + pad2(week);
  }

  function monthTitle(year, month) {
    return year + '年' + (month + 1) + '月';
  }

  function monthFirstISO(year, month) {
    return year + '-' + pad2(month + 1) + '-01';
  }

  function monthLastISO(year, month) {
    var lastDay = new Date(year, month + 1, 0).getDate();
    return year + '-' + pad2(month + 1) + '-' + pad2(lastDay);
  }

  function calendarDays(year, month) {
    var firstMonday = D.weekStartISO(monthFirstISO(year, month));
    var days = [];
    for (var i = 0; i < 42; i += 1) {
      var iso = D.addDays(firstMonday, i);
      var date = D.fromISO(iso);
      days.push({
        iso: iso,
        day: date.getDate(),
        inMonth: date.getFullYear() === year && date.getMonth() === month
      });
    }
    return days;
  }

  function monthWeeks(year, month) {
    var lastISO = monthLastISO(year, month);
    var monday = D.weekStartISO(monthFirstISO(year, month));
    var weeks = [];
    while (monday && monday <= lastISO && weeks.length < 6) {
      weeks.push(monday);
      monday = D.addDays(monday, 7);
    }
    return weeks;
  }

  function weekNumber(monday) {
    var value = isoWeekValue(monday);
    return value ? parseInt(value.slice(6), 10) : 0;
  }

  function weekRangeText(monday) {
    var start = D.fromISO(monday);
    var end = D.fromISO(D.addDays(monday, 6));
    if (!start || !end) return '';
    return (start.getMonth() + 1) + '月' + start.getDate() + '日 – ' +
      (end.getMonth() + 1) + '月' + end.getDate() + '日';
  }

  function analysisView(rootEl) {
    var app = TL.app;
    var saved = app.getAnalysisState();
    var tab = saved && saved.tab === 'review' ? 'review' : 'today';
    var subView = null;

    var view = UI.el('section', { class: 'analysis-view' });
    var tabsEl = UI.el('div', { class: 'analysis-tabs', attrs: { role: 'tablist', 'aria-label': '分析页面' } });
    var datePickEl = null;
    var pickerMenuEl = null;
    var pickerView = null;

    function currentPickerContext() {
      if (tab === 'review') {
        var review = app.getReviewState() || {};
        var scope = review.scope === 'week' || review.scope === 'month' || review.scope === 'year'
          ? review.scope
          : 'day';
        return {
          scope: scope,
          anchor: review.anchor || app.getTodayDate(),
          label: SCOPE_LABELS[scope]
        };
      }
      return { scope: 'day', anchor: app.getSelectedDate(), label: SCOPE_LABELS.day };
    }

    function jumpReviewRange(scope, anchor) {
      if (tab !== 'review') return;
      if (subView && typeof subView.setRange === 'function') {
        subView.setRange(scope, anchor);
      } else {
        app.setReviewState({ scope: scope, anchor: anchor });
        syncDatePicker();
      }
    }

    function chooseAnchor(scope, anchor) {
      closePickerMenu();
      if (tab === 'review') {
        jumpReviewRange(scope, anchor);
      } else if (scope === 'day') {
        app.openDate(anchor);
      }
    }

    function closePickerMenu() {
      if (pickerMenuEl && pickerMenuEl.parentNode) pickerMenuEl.parentNode.removeChild(pickerMenuEl);
      pickerMenuEl = null;
      pickerView = null;
      if (datePickEl) {
        datePickEl.classList.remove('is-open');
        datePickEl.setAttribute('aria-expanded', 'false');
      }
    }

    function openPickerMenu() {
      if (!datePickEl) return;
      var ctx = currentPickerContext();
      var anchorDate = D.fromISO(ctx.anchor) || D.fromISO(app.getTodayDate()) || new Date();
      var year = anchorDate.getFullYear();
      pickerView = {
        scope: ctx.scope,
        anchor: ctx.anchor,
        year: year,
        month: anchorDate.getMonth(),
        decadeStart: Math.floor(year / 10) * 10
      };
      renderPickerMenu();
      datePickEl.classList.add('is-open');
      datePickEl.setAttribute('aria-expanded', 'true');
    }

    function togglePickerMenu() {
      if (pickerMenuEl) closePickerMenu();
      else openPickerMenu();
    }

    function shiftMonth(delta) {
      if (!pickerView) return;
      var next = new Date(pickerView.year, pickerView.month + delta, 1, 12, 0, 0, 0);
      pickerView.year = next.getFullYear();
      pickerView.month = next.getMonth();
      renderPickerMenu();
    }

    function renderPickerMenu() {
      if (!datePickEl || !pickerView) return;
      if (!pickerMenuEl) {
        pickerMenuEl = UI.el('div', { class: 'picker-menu' });
        datePickEl.appendChild(pickerMenuEl);
      }
      UI.clear(pickerMenuEl);
      var ctx = currentPickerContext();
      var anchor = ctx.anchor || app.getTodayDate();
      var today = app.getTodayDate();
      pickerMenuEl.setAttribute('role', 'dialog');
      pickerMenuEl.setAttribute('aria-label', SCOPE_LABELS[pickerView.scope] || SCOPE_LABELS.day);

      var isMonthNav = pickerView.scope === 'day' || pickerView.scope === 'week';
      var prevLabel = isMonthNav ? '上个月' : pickerView.scope === 'month' ? '上一年' : '上一个十年';
      var nextLabel = isMonthNav ? '下个月' : pickerView.scope === 'month' ? '下一年' : '下一个十年';
      var titleText = pickerView.scope === 'day' || pickerView.scope === 'week'
        ? monthTitle(pickerView.year, pickerView.month)
        : pickerView.scope === 'month'
          ? pickerView.year + '年'
          : pickerView.decadeStart + '–' + (pickerView.decadeStart + 9);

      var prev = UI.el('button', {
        class: 'icon-button picker-nav',
        type: 'button',
        attrs: { 'aria-label': prevLabel }
      }, UI.icon('chevronLeft'));
      prev.addEventListener('click', function (event) {
        event.stopPropagation();
        if (isMonthNav) shiftMonth(-1);
        else if (pickerView.scope === 'month') {
          pickerView.year -= 1;
          renderPickerMenu();
        } else {
          pickerView.decadeStart -= 10;
          renderPickerMenu();
        }
      });
      var next = UI.el('button', {
        class: 'icon-button picker-nav',
        type: 'button',
        attrs: { 'aria-label': nextLabel }
      }, UI.icon('chevronRight'));
      next.addEventListener('click', function (event) {
        event.stopPropagation();
        if (isMonthNav) shiftMonth(1);
        else if (pickerView.scope === 'month') {
          pickerView.year += 1;
          renderPickerMenu();
        } else {
          pickerView.decadeStart += 10;
          renderPickerMenu();
        }
      });
      pickerMenuEl.appendChild(UI.el('div', { class: 'picker-menu-head' }, [
        prev,
        UI.el('span', { class: 'picker-title', text: titleText }),
        next
      ]));

      if (pickerView.scope === 'day') {
        pickerMenuEl.appendChild(buildDayBody(anchor, today));
      } else if (pickerView.scope === 'week') {
        pickerMenuEl.appendChild(buildWeekBody(anchor));
      } else if (pickerView.scope === 'month') {
        pickerMenuEl.appendChild(buildMonthBody(anchor, today));
      } else {
        pickerMenuEl.appendChild(buildYearBody(anchor, today));
      }
    }

    function buildDayBody(anchor, today) {
      var wrap = UI.el('div', { class: 'picker-calendar' });
      var headers = UI.el('div', { class: 'picker-weekdays' });
      WEEKDAY_HEADERS.forEach(function (label) {
        headers.appendChild(UI.el('span', { class: 'picker-weekday', text: label }));
      });
      wrap.appendChild(headers);
      var grid = UI.el('div', { class: 'picker-days' });
      calendarDays(pickerView.year, pickerView.month).forEach(function (item) {
        var button = UI.el('button', {
          class: 'picker-day' +
            (item.inMonth ? '' : ' is-outside') +
            (item.iso === today ? ' is-today' : '') +
            (item.iso === anchor ? ' is-selected' : ''),
          type: 'button',
          text: String(item.day),
          attrs: { 'aria-label': D.formatDateCN(item.iso), 'aria-pressed': item.iso === anchor ? 'true' : 'false' }
        });
        button.addEventListener('click', function (event) {
          event.stopPropagation();
          chooseAnchor('day', item.iso);
        });
        grid.appendChild(button);
      });
      wrap.appendChild(grid);
      return wrap;
    }

    function buildWeekBody(anchor) {
      var list = UI.el('div', { class: 'picker-weeks' });
      var anchorMonday = D.weekStartISO(anchor);
      monthWeeks(pickerView.year, pickerView.month).forEach(function (monday) {
        var selected = monday === anchorMonday;
        var button = UI.el('button', {
          class: 'picker-week' + (selected ? ' is-selected' : ''),
          type: 'button',
          attrs: { 'aria-pressed': selected ? 'true' : 'false' }
        }, [
          UI.el('span', { class: 'picker-week-label', text: '第 ' + weekNumber(monday) + ' 周' }),
          UI.el('span', { class: 'picker-week-range', text: weekRangeText(monday) })
        ]);
        button.addEventListener('click', function (event) {
          event.stopPropagation();
          chooseAnchor('week', monday);
        });
        list.appendChild(button);
      });
      return list;
    }

    function buildMonthBody(anchor, today) {
      var grid = UI.el('div', { class: 'picker-months' });
      var anchorDate = D.fromISO(anchor);
      var todayDate = D.fromISO(today);
      var anchorYear = anchorDate ? anchorDate.getFullYear() : -1;
      var anchorMonth = anchorDate ? anchorDate.getMonth() : -1;
      var todayYear = todayDate ? todayDate.getFullYear() : -1;
      var todayMonth = todayDate ? todayDate.getMonth() : -1;
      for (var month = 0; month < 12; month += 1) {
        (function (targetMonth) {
          var selected = pickerView.year === anchorYear && targetMonth === anchorMonth;
          var current = pickerView.year === todayYear && targetMonth === todayMonth;
          var button = UI.el('button', {
            class: 'picker-month' + (current ? ' is-current' : '') + (selected ? ' is-selected' : ''),
            type: 'button',
            text: (targetMonth + 1) + '月',
            attrs: {
              'aria-label': pickerView.year + '年' + (targetMonth + 1) + '月',
              'aria-pressed': selected ? 'true' : 'false'
            }
          });
          button.addEventListener('click', function (event) {
            event.stopPropagation();
            chooseAnchor('month', pickerView.year + '-' + pad2(targetMonth + 1) + '-01');
          });
          grid.appendChild(button);
        })(month);
      }
      return grid;
    }

    function buildYearBody(anchor, today) {
      var grid = UI.el('div', { class: 'picker-years' });
      var anchorYear = parseInt((anchor || '').slice(0, 4), 10);
      var todayYear = parseInt((today || '').slice(0, 4), 10);
      var start = pickerView.decadeStart;
      for (var i = 0; i < 10; i += 1) {
        (function (year) {
          var selected = year === anchorYear;
          var button = UI.el('button', {
            class: 'picker-year' + (year === todayYear ? ' is-current' : '') + (selected ? ' is-selected' : ''),
            type: 'button',
            text: String(year),
            attrs: { 'aria-label': year + '年', 'aria-pressed': selected ? 'true' : 'false' }
          });
          button.addEventListener('click', function (event) {
            event.stopPropagation();
            chooseAnchor('year', year + '-01-01');
          });
          grid.appendChild(button);
        })(start + i);
      }
      return grid;
    }

    function syncDatePicker() {
      if (!datePickEl) return;
      var ctx = currentPickerContext();
      datePickEl.title = ctx.label;
      datePickEl.setAttribute('aria-label', ctx.label);
      if (pickerMenuEl && pickerView && (pickerView.scope !== ctx.scope || pickerView.anchor !== ctx.anchor)) {
        closePickerMenu();
      }
    }

    function buildDatePicker() {
      pickerMenuEl = null;
      pickerView = null;
      var picker = UI.el('div', {
        class: 'analysis-date-pick',
        title: '选择日期',
        attrs: { role: 'button', tabindex: '0', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }
      });
      picker.appendChild(UI.icon('today'));
      datePickEl = picker;
      picker.addEventListener('click', function (event) {
        if (pickerMenuEl && pickerMenuEl.contains(event.target)) return;
        event.preventDefault();
        togglePickerMenu();
      });
      picker.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        togglePickerMenu();
      });
      syncDatePicker();
      return picker;
    }

    function onDocumentPointer(event) {
      if (!pickerMenuEl) return;
      if (datePickEl && datePickEl.contains(event.target)) return;
      closePickerMenu();
    }

    function onDocumentKeydown(event) {
      if (event.key !== 'Escape' || !pickerMenuEl) return;
      closePickerMenu();
      if (datePickEl) datePickEl.focus();
    }

    var contentEl = UI.el('div', { class: 'analysis-content' });
    view.appendChild(tabsEl);
    view.appendChild(contentEl);

    function renderTabs() {
      closePickerMenu();
      UI.clear(tabsEl);
      [
        { value: 'today', label: '记录' },
        { value: 'review', label: '复盘' }
      ].forEach(function (item) {
        var button = UI.el('button', {
          class: 'analysis-tab' + (tab === item.value ? ' is-active' : ''),
          type: 'button',
          text: item.label,
          attrs: { role: 'tab', 'aria-selected': tab === item.value ? 'true' : 'false' }
        });
        button.addEventListener('click', function () { switchTab(item.value); });
        tabsEl.appendChild(button);
      });
      datePickEl = buildDatePicker();
      tabsEl.appendChild(datePickEl);
    }

    function destroySub() {
      if (subView && typeof subView.destroy === 'function') {
        try {
          subView.destroy();
        } catch (error) {}
      }
      subView = null;
    }

    function mountSub() {
      destroySub();
      UI.clear(contentEl);
      if (tab === 'review' && TL.views.review) {
        subView = TL.views.review.mount(contentEl, {
          onRangeChange: function () { syncDatePicker(); }
        });
      } else if (TL.views.today) {
        subView = TL.views.today.mount(contentEl);
      }
    }

    function switchTab(next) {
      if (next === tab) return;
      tab = next;
      app.setAnalysisState({ tab: tab });
      renderTabs();
      mountSub();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    renderTabs();
    mountSub();
    rootEl.appendChild(view);
    document.addEventListener('pointerdown', onDocumentPointer, true);
    document.addEventListener('keydown', onDocumentKeydown, true);

    function forward(name) {
      return function (value) {
        if (subView && typeof subView[name] === 'function') subView[name](value);
      };
    }

    return {
      destroy: function () {
        document.removeEventListener('pointerdown', onDocumentPointer, true);
        document.removeEventListener('keydown', onDocumentKeydown, true);
        closePickerMenu();
        destroySub();
      },
      onTimerTick: forward('onTimerTick'),
      onThemeChange: forward('onThemeChange'),
      onSettingsChange: forward('onSettingsChange'),
      onDateChange: forward('onDateChange'),
      onResize: forward('onResize')
    };
  }

  TL.views.analysis = { mount: analysisView };
})(typeof window !== 'undefined' ? window : globalThis);
