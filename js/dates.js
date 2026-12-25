(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./util.js'));
  } else {
    root.TL = root.TL || {};
    root.TL.dates = factory(root.TL.util);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U) {
  'use strict';

  var WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  var WEEKDAYS_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function toISO(date) {
    var value = date instanceof Date ? date : new Date();
    return (
      String(value.getFullYear()).padStart(4, '0') +
      '-' +
      pad(value.getMonth() + 1) +
      '-' +
      pad(value.getDate())
    );
  }

  function todayISO(now) {
    return toISO(now instanceof Date ? now : new Date());
  }

  function fromISO(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null;
    var parts = String(iso).split('-').map(Number);
    var date = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
    if (
      date.getFullYear() !== parts[0] ||
      date.getMonth() !== parts[1] - 1 ||
      date.getDate() !== parts[2]
    ) {
      return null;
    }
    return date;
  }

  function addDays(iso, amount) {
    var date = fromISO(iso);
    if (!date) return null;
    return toISO(new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount, 12, 0, 0, 0));
  }

  function addMonths(iso, amount) {
    var date = fromISO(iso);
    if (!date) return null;
    var year = date.getFullYear();
    var month = date.getMonth() + amount;
    var day = Math.min(date.getDate(), daysInMonth(year + Math.floor(month / 12), ((month % 12) + 12) % 12 + 1));
    var target = new Date(year, month, 1, 12, 0, 0, 0);
    return toISO(new Date(target.getFullYear(), target.getMonth(), day, 12, 0, 0, 0));
  }

  function addYears(iso, amount) {
    var date = fromISO(iso);
    if (!date) return null;
    var year = date.getFullYear() + amount;
    var month = date.getMonth();
    var day = Math.min(date.getDate(), daysInMonth(year, month + 1));
    return toISO(new Date(year, month, day, 12, 0, 0, 0));
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function weekdayIndexMonday(iso) {
    var date = fromISO(iso);
    if (!date) return 0;
    return (date.getDay() + 6) % 7;
  }

  function weekdayCN(iso, short) {
    var date = fromISO(iso);
    if (!date) return '';
    return (short ? WEEKDAYS_SHORT : WEEKDAYS)[date.getDay()];
  }

  function weekStartISO(iso) {
    var date = fromISO(iso);
    if (!date) return null;
    return addDays(iso, -weekdayIndexMonday(iso));
  }

  function weekEndISO(iso) {
    return addDays(weekStartISO(iso), 6);
  }

  function datesBetween(startIso, endIso) {
    var result = [];
    var cursor = startIso;
    var guard = 0;
    while (cursor && cursor <= endIso && guard < 4000) {
      result.push(cursor);
      cursor = addDays(cursor, 1);
      guard += 1;
    }
    return result;
  }

  function rangeFor(scope, anchorIso) {
    var anchor = fromISO(anchorIso) ? anchorIso : todayISO();
    var start;
    var end;
    if (scope === 'week') {
      start = weekStartISO(anchor);
      end = addDays(start, 6);
    } else if (scope === 'month') {
      var date = fromISO(anchor);
      start = toISO(new Date(date.getFullYear(), date.getMonth(), 1, 12, 0, 0, 0));
      end = toISO(new Date(date.getFullYear(), date.getMonth() + 1, 0, 12, 0, 0, 0));
    } else if (scope === 'year') {
      var yearDate = fromISO(anchor);
      start = toISO(new Date(yearDate.getFullYear(), 0, 1, 12, 0, 0, 0));
      end = toISO(new Date(yearDate.getFullYear(), 11, 31, 12, 0, 0, 0));
    } else {
      start = anchor;
      end = anchor;
    }
    return {
      scope: scope === 'week' || scope === 'month' || scope === 'year' ? scope : 'day',
      anchor: anchor,
      start: start,
      end: end,
      dates: datesBetween(start, end)
    };
  }

  function shiftAnchor(scope, anchorIso, amount) {
    if (scope === 'week') return addDays(anchorIso, 7 * amount);
    if (scope === 'month') {
      var date = fromISO(anchorIso);
      if (!date) return anchorIso;
      return toISO(new Date(date.getFullYear(), date.getMonth() + amount, 1, 12, 0, 0, 0));
    }
    if (scope === 'year') {
      var yearDate = fromISO(anchorIso);
      if (!yearDate) return anchorIso;
      return toISO(new Date(yearDate.getFullYear() + amount, 0, 1, 12, 0, 0, 0));
    }
    return addDays(anchorIso, amount);
  }

  function formatDateCN(iso, options) {
    var date = fromISO(iso);
    if (!date) return '';
    var withYear = !options || options.withYear !== false;
    var withWeekday = !options || options.withWeekday !== false;
    var text = (withYear ? date.getFullYear() + '年' : '') + (date.getMonth() + 1) + '月' + date.getDate() + '日';
    if (withWeekday) text += ' ' + weekdayCN(iso);
    return text;
  }

  function formatShortDateCN(iso, withYear) {
    var date = fromISO(iso);
    if (!date) return '';
    return (withYear ? date.getFullYear() + '年' : '') + (date.getMonth() + 1) + '月' + date.getDate() + '日';
  }

  function formatRange(scope, range) {
    if (scope === 'day') return formatDateCN(range.start);
    if (scope === 'week') {
      var startDate = fromISO(range.start);
      var endDate = fromISO(range.end);
      if (!startDate || !endDate) return '';
      if (startDate.getFullYear() === endDate.getFullYear()) {
        return (
          startDate.getFullYear() +
          '年' +
          (startDate.getMonth() + 1) +
          '月' +
          startDate.getDate() +
          '日 – ' +
          (endDate.getMonth() + 1) +
          '月' +
          endDate.getDate() +
          '日'
        );
      }
      return formatShortDateCN(range.start, true) + ' – ' + formatShortDateCN(range.end, true);
    }
    if (scope === 'month') {
      var monthDate = fromISO(range.start);
      return monthDate ? monthDate.getFullYear() + '年' + (monthDate.getMonth() + 1) + '月' : '';
    }
    var yearDate = fromISO(range.start);
    return yearDate ? yearDate.getFullYear() + '年' : '';
  }

  function isFuture(iso, today) {
    var base = today || todayISO();
    return !!iso && iso > base;
  }

  function sameMonth(a, b) {
    var da = fromISO(a);
    var db = fromISO(b);
    if (!da || !db) return false;
    return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth();
  }

  function monthKey(iso) {
    var date = fromISO(iso);
    if (!date) return '';
    return date.getFullYear() + '-' + pad(date.getMonth() + 1);
  }

  function monthLabel(iso) {
    var date = fromISO(iso);
    return date ? date.getMonth() + 1 + '月' : '';
  }

  function pathForDate(dir, iso) {
    var text = String(iso || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
    var parts = text.split('-');
    return [dir || '', parts[0], parts[1], text + '.md'].filter(Boolean).join('/');
  }

  function dateFromPath(path) {
    var match = /(^|\/)(\d{4}-\d{2}-\d{2})\.md$/.exec(String(path || ''));
    return match ? match[2] : null;
  }

  return {
    WEEKDAYS: WEEKDAYS,
    WEEKDAYS_SHORT: WEEKDAYS_SHORT,
    toISO: toISO,
    todayISO: todayISO,
    fromISO: fromISO,
    addDays: addDays,
    addMonths: addMonths,
    addYears: addYears,
    daysInMonth: daysInMonth,
    weekdayIndexMonday: weekdayIndexMonday,
    weekdayCN: weekdayCN,
    weekStartISO: weekStartISO,
    weekEndISO: weekEndISO,
    datesBetween: datesBetween,
    rangeFor: rangeFor,
    shiftAnchor: shiftAnchor,
    formatDateCN: formatDateCN,
    formatShortDateCN: formatShortDateCN,
    formatRange: formatRange,
    isFuture: isFuture,
    sameMonth: sameMonth,
    monthKey: monthKey,
    monthLabel: monthLabel,
    pathForDate: pathForDate,
    dateFromPath: dateFromPath
  };
});