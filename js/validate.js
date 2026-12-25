(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./util.js'), require('./markdown.js'));
  } else {
    root.TL = root.TL || {};
    root.TL.validate = factory(root.TL.util, root.TL.markdown);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U, M) {
  'use strict';

  function isFilled(value) {
    return value !== null && value !== undefined && String(value).trim() !== '';
  }

  function prepareRecord(record) {
    var input = record || {};
    var errors = [];
    var prepared = {
      uid: input.uid || null,
      diary: U.normalizeText(input.diary || ''),
      wake: '',
      sleep: '',
      entries: []
    };

    if (isFilled(input.wake)) {
      prepared.wake = U.normalizeTime(input.wake);
      if (!prepared.wake) errors.push({ code: 'invalid-wake', field: 'wake', message: '起床时间格式不合法' });
    }
    if (isFilled(input.sleep)) {
      prepared.sleep = U.normalizeTime(input.sleep);
      if (!prepared.sleep) errors.push({ code: 'invalid-sleep', field: 'sleep', message: '入睡时间格式不合法' });
    }

    var entries = Array.isArray(input.entries) ? input.entries : [];
    for (var i = 0; i < entries.length; i += 1) {
      var source = entries[i] || {};
      var category = U.trimOrEmpty(source.category).replace(/[\r\n]+/g, ' ');
      var description = String(source.description === null || source.description === undefined ? '' : source.description)
        .replace(/[\r\n]+/g, ' ')
        .trim();
      var startRaw = source.start;
      var endRaw = source.end;
      var empty = !category && !isFilled(startRaw) && !isFilled(endRaw) && !description;
      if (empty) continue;

      var entry = {
        id: source.id || U.uuid(),
        category: category,
        start: '',
        end: '',
        description: description
      };

      if (isFilled(startRaw)) {
        entry.start = U.normalizeTime(startRaw);
        if (!entry.start) {
          errors.push({
            code: 'invalid-entry-start',
            field: 'entries.' + i + '.start',
            index: i,
            message: '第 ' + (i + 1) + ' 条的开始时间格式不合法'
          });
        }
      }
      if (isFilled(endRaw)) {
        entry.end = U.normalizeTime(endRaw);
        if (!entry.end) {
          errors.push({
            code: 'invalid-entry-end',
            field: 'entries.' + i + '.end',
            index: i,
            message: '第 ' + (i + 1) + ' 条的结束时间格式不合法'
          });
        }
      }
      prepared.entries.push(entry);
    }

    return { record: prepared, errors: errors };
  }

  function validateRecord(record) {
    var preparedResult = prepareRecord(record);
    var prepared = preparedResult.record;
    var errors = preparedResult.errors.slice();

    var hasTimeData = !!(prepared.wake || prepared.sleep || prepared.entries.length);
    if (!hasTimeData) {
      return { ok: errors.length === 0, errors: errors, record: prepared, hasTimeData: false };
    }

    if (!prepared.wake) {
      errors.push({ code: 'missing-wake', field: 'wake', message: '请填写起床时间' });
    }
    if (!prepared.sleep) {
      errors.push({ code: 'missing-sleep', field: 'sleep', message: '请填写入睡时间' });
    }

    var wakeMinutes = U.timeToMinutes(prepared.wake);
    var sleepMinutes = U.timeToMinutes(prepared.sleep);
    if (prepared.wake && prepared.sleep && wakeMinutes !== null && sleepMinutes !== null && sleepMinutes < wakeMinutes) {
      errors.push({ code: 'sleep-before-wake', field: 'sleep', message: '入睡时间不能早于起床时间' });
    }

    for (var i = 0; i < prepared.entries.length; i += 1) {
      var entry = prepared.entries[i];
      if (!entry.category) {
        errors.push({
          code: 'missing-category',
          field: 'entries.' + i + '.category',
          index: i,
          message: '第 ' + (i + 1) + ' 条缺少分类'
        });
      }
      if (!entry.start) {
        errors.push({
          code: 'missing-entry-start',
          field: 'entries.' + i + '.start',
          index: i,
          message: '第 ' + (i + 1) + ' 条缺少开始时间'
        });
      }
      if (!entry.end) {
        errors.push({
          code: 'missing-entry-end',
          field: 'entries.' + i + '.end',
          index: i,
          message: '第 ' + (i + 1) + ' 条缺少结束时间'
        });
      }

      if (!entry.start || !entry.end) continue;

      var start = U.timeToMinutes(entry.start);
      var end = U.timeToMinutes(entry.end);
      if (start === null || end === null) continue;
      if (end < start) {
        errors.push({
          code: 'entry-cross-midnight',
          field: 'entries.' + i + '.end',
          index: i,
          message: '第 ' + (i + 1) + ' 条不能跨午夜，结束时间需不早于开始时间'
        });
      }
      if (wakeMinutes !== null && sleepMinutes !== null && sleepMinutes >= wakeMinutes) {
        if (start < wakeMinutes || end > sleepMinutes) {
          errors.push({
            code: 'entry-outside-schedule',
            field: 'entries.' + i + '.start',
            index: i,
            message: '第 ' + (i + 1) + ' 条超出起床至入睡范围'
          });
        }
      }
    }

    if (wakeMinutes !== null && sleepMinutes !== null && sleepMinutes >= wakeMinutes) {
      var span = sleepMinutes - wakeMinutes;
      var recorded = 0;
      for (var k = 0; k < prepared.entries.length; k += 1) {
        if (prepared.entries[k].start && prepared.entries[k].end) {
          var duration = U.minutesBetween(prepared.entries[k].start, prepared.entries[k].end);
          if (duration !== null && duration > 0) recorded += duration;
        }
      }
      if (recorded > span) {
        errors.push({
          code: 'negative-unrecorded',
          field: 'entries',
          message: '记录总时长超过起床至入睡跨度，未记录时长不能为负数'
        });
      }
    }

    var intervals = [];
    for (var j = 0; j < prepared.entries.length; j += 1) {
      var item = prepared.entries[j];
      if (!item.start || !item.end) continue;
      var s = U.timeToMinutes(item.start);
      var e = U.timeToMinutes(item.end);
      if (s === null || e === null || e === s) continue;
      intervals.push({ start: s, end: e, index: j });
    }
    intervals.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return a.end - b.end;
    });
    var currentEnd = null;
    var currentIndex = null;
    for (var n = 0; n < intervals.length; n += 1) {
      var interval = intervals[n];
      if (currentEnd !== null && interval.start < currentEnd) {
        errors.push({
          code: 'entry-overlap',
          field: 'entries.' + interval.index + '.start',
          index: interval.index,
          message: '第 ' + (currentIndex + 1) + ' 条与第 ' + (interval.index + 1) + ' 条时间重叠'
        });
      }
      if (currentEnd === null || interval.end > currentEnd) {
        currentEnd = interval.end;
        currentIndex = interval.index;
      }
    }

    prepared.entries.sort(function (a, b) {
      var aStart = U.timeToMinutes(a.start);
      var bStart = U.timeToMinutes(b.start);
      if (aStart !== bStart) return (aStart === null ? 0 : aStart) - (bStart === null ? 0 : bStart);
      var aEnd = U.timeToMinutes(a.end);
      var bEnd = U.timeToMinutes(b.end);
      return (aEnd === null ? 0 : aEnd) - (bEnd === null ? 0 : bEnd);
    });

    return {
      ok: errors.length === 0,
      errors: errors,
      record: prepared,
      hasTimeData: true
    };
  }

  return {
    prepareRecord: prepareRecord,
    validateRecord: validateRecord
  };
});