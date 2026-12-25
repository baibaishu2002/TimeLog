(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TL = root.TL || {};
    root.TL.util = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TIME_MAX = 23 * 60 + 55;
  var TIME_MINUTES_MAX = 24 * 60 - 1;

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function parseTime(value) {
    if (value === null || value === undefined) return null;
    var match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(value).trim());
    if (!match) return null;
    var hours = Number(match[1]);
    var minutes = Number(match[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
    return { hours: hours, minutes: minutes, total: hours * 60 + minutes };
  }

  function formatTime(total) {
    if (!Number.isFinite(total)) return '—';
    var normalized = ((Math.round(total) % 1440) + 1440) % 1440;
    return pad2(Math.floor(normalized / 60)) + ':' + pad2(normalized % 60);
  }

  function formatAverageTime(total) {
    if (!Number.isFinite(total)) return '—';
    return formatTime(clamp(Math.round(total), 0, TIME_MINUTES_MAX));
  }

  /**
   * 文档规定的“二舍三入”：分钟余数为 1/2 向下，3/4 向上。
   * 当天上限为 23:55，绝不进位到次日。
   */
  function round5(total) {
    if (!Number.isFinite(total)) return 0;
    var value = Math.round(total);
    var remainder = value % 5;
    var rounded = remainder <= 2 ? value - remainder : value + (5 - remainder);
    return clamp(rounded, 0, TIME_MAX);
  }

  function normalizeTime(value) {
    var parsed = parseTime(value);
    if (!parsed) return '';
    return formatTime(round5(parsed.total));
  }

  function timeToMinutes(value) {
    var parsed = parseTime(value);
    return parsed ? parsed.total : null;
  }

  function minutesBetween(start, end) {
    var startTotal = timeToMinutes(start);
    var endTotal = timeToMinutes(end);
    if (startTotal === null || endTotal === null) return null;
    return endTotal - startTotal;
  }

  function formatDuration(minutes) {
    if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
      return '—';
    }
    var rounded = Math.round(minutes);
    var sign = rounded < 0 ? '-' : '';
    var abs = Math.abs(rounded);
    var hours = Math.floor(abs / 60);
    var mins = abs % 60;
    if (hours > 0) return sign + hours + 'h' + pad2(mins) + 'min';
    return sign + mins + 'min';
  }

  function formatPercent(ratio) {
    if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—';
    var percent = ratio * 100;
    if (percent > 0 && percent < 1) return '<1%';
    return Math.round(percent) + '%';
  }

  function averageMinutes(values) {
    if (!Array.isArray(values) || values.length === 0) return null;
    var total = 0;
    var count = 0;
    for (var i = 0; i < values.length; i += 1) {
      if (Number.isFinite(values[i])) {
        total += values[i];
        count += 1;
      }
    }
    if (!count) return null;
    return total / count;
  }

  function hashText(text) {
    var source = String(text === null || text === undefined ? '' : text);
    var hash = 0x811c9dc5;
    for (var i = 0; i < source.length; i += 1) {
      hash ^= source.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }

  function uuid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    var random = Math.random().toString(36).slice(2, 10);
    return 'id-' + Date.now().toString(36) + '-' + random;
  }

  function formatUid(date) {
    var value = date instanceof Date ? date : new Date();
    return (
      String(value.getFullYear()).padStart(4, '0') +
      pad2(value.getMonth() + 1) +
      pad2(value.getDate()) +
      pad2(value.getHours()) +
      pad2(value.getMinutes()) +
      pad2(value.getSeconds())
    );
  }

  function uidToDate(uid) {
    if (!/^\d{14}$/.test(String(uid || ''))) return null;
    var text = String(uid);
    var year = Number(text.slice(0, 4));
    var month = Number(text.slice(4, 6));
    var day = Number(text.slice(6, 8));
    var hours = Number(text.slice(8, 10));
    var minutes = Number(text.slice(10, 12));
    var seconds = Number(text.slice(12, 14));
    var date = new Date(year, month - 1, day, hours, minutes, seconds, 0);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day ||
      date.getHours() !== hours ||
      date.getMinutes() !== minutes ||
      date.getSeconds() !== seconds
    ) {
      return null;
    }
    return date;
  }

  /**
   * 以设备本地时间生成 14 位 UID；与上一次生成的 UID 冲突时递增 1 秒。
   */
  function nextUid(lastUid, now) {
    var current = now instanceof Date ? now : new Date();
    var candidate = formatUid(current);
    if (/^\d{14}$/.test(String(lastUid || '')) && candidate <= String(lastUid)) {
      var base = uidToDate(lastUid) || current;
      var next = new Date(base.getTime() + 1000);
      candidate = formatUid(next);
      var guard = 0;
      while (candidate <= String(lastUid) && guard < 120) {
        next = new Date(next.getTime() + 1000);
        candidate = formatUid(next);
        guard += 1;
      }
    }
    return candidate;
  }

  function normalizeText(text) {
    return String(text === null || text === undefined ? '' : text)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n');
  }

  function isBlank(value) {
    return String(value === null || value === undefined ? '' : value).trim() === '';
  }

  function trimOrEmpty(value) {
    return isBlank(value) ? '' : String(value).trim();
  }

  function clampNumber(value, min, max, fallback) {
    var number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return clamp(number, min, max);
  }

  function normalizeHexColor(value, fallback) {
    if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) {
      return value.toLowerCase();
    }
    return fallback || '#8a958e';
  }

  function escapeMermaidName(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/"/g, "'")
      .replace(/[\r\n]+/g, ' ')
      .trim();
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments;
      var context = this;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        fn.apply(context, args);
      }, wait);
    };
  }

  function sum(values) {
    var total = 0;
    for (var i = 0; i < values.length; i += 1) {
      var value = Number(values[i]);
      if (Number.isFinite(value)) total += value;
    }
    return total;
  }

  return {
    TIME_MAX: TIME_MAX,
    TIME_MINUTES_MAX: TIME_MINUTES_MAX,
    pad2: pad2,
    clamp: clamp,
    parseTime: parseTime,
    formatTime: formatTime,
    formatAverageTime: formatAverageTime,
    round5: round5,
    normalizeTime: normalizeTime,
    timeToMinutes: timeToMinutes,
    minutesBetween: minutesBetween,
    formatDuration: formatDuration,
    formatPercent: formatPercent,
    averageMinutes: averageMinutes,
    hashText: hashText,
    uuid: uuid,
    formatUid: formatUid,
    uidToDate: uidToDate,
    nextUid: nextUid,
    normalizeText: normalizeText,
    isBlank: isBlank,
    trimOrEmpty: trimOrEmpty,
    clampNumber: clampNumber,
    normalizeHexColor: normalizeHexColor,
    escapeMermaidName: escapeMermaidName,
    debounce: debounce,
    sum: sum
  };
});