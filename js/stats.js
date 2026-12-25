(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./util.js'), require('./markdown.js'));
  } else {
    root.TL = root.TL || {};
    root.TL.stats = factory(root.TL.util, root.TL.markdown);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U, M) {
  'use strict';

  function isFuture(iso, today) {
    return !!iso && !!today && iso > today;
  }

  function groupCategories(entries) {
    var map = new Map();
    var result = [];
    for (var i = 0; i < (entries || []).length; i += 1) {
      var entry = entries[i];
      var name = U.trimOrEmpty(entry.category);
      if (!name) continue;
      if (!map.has(name)) {
        var item = { name: name, minutes: 0 };
        map.set(name, item);
        result.push(item);
      }
      map.get(name).minutes += Math.max(0, M.entryMinutes(entry));
    }
    return result;
  }

  function buildDayStats(iso, record, today) {
    var source = record || {};
    var entries = Array.isArray(source.entries) ? source.entries : [];
    var wake = source.wake || null;
    var sleep = source.sleep || null;
    var wakeM = U.timeToMinutes(wake);
    var sleepM = U.timeToMinutes(sleep);
    var hasData = !!(wake || sleep || entries.length);
    var span = wakeM !== null && sleepM !== null && sleepM >= wakeM ? sleepM - wakeM : null;
    var recorded = 0;
    for (var i = 0; i < entries.length; i += 1) {
      recorded += Math.max(0, M.entryMinutes(entries[i]));
    }
    var unrecorded = span === null ? null : Math.max(0, span - recorded);
    var coverage = span !== null && span > 0 ? recorded / span : null;
    var categories = groupCategories(entries);
    return {
      date: iso,
      future: isFuture(iso, today),
      hasData: hasData,
      wake: wake,
      sleep: sleep,
      wakeMinutes: wakeM,
      sleepMinutes: sleepM,
      span: span,
      recorded: recorded,
      unrecorded: unrecorded,
      coverage: coverage,
      entryCount: entries.length,
      categories: categories,
      record: source
    };
  }

  function buildRows(dates, recordsByDate, today) {
    var rows = [];
    for (var i = 0; i < (dates || []).length; i += 1) {
      var iso = dates[i];
      var record = recordsByDate && typeof recordsByDate.get === 'function'
        ? recordsByDate.get(iso)
        : recordsByDate
          ? recordsByDate[iso]
          : null;
      rows.push(buildDayStats(iso, record || { diary: '', wake: null, sleep: null, entries: [] }, today));
    }
    return rows;
  }

  function aggregateRows(rows, today) {
    var active = [];
    for (var i = 0; i < (rows || []).length; i += 1) {
      var row = rows[i];
      if (row && !row.future && row.hasData) active.push(row);
    }

    var totalRecorded = 0;
    var unrecordedTotal = 0;
    var hasUnrecorded = false;
    var coverageRecorded = 0;
    var coverageSpan = 0;
    var avgWakeValues = [];
    var avgSleepValues = [];
    var avgValidDays = 0;
    var categoryMap = new Map();
    var categories = [];

    for (var j = 0; j < active.length; j += 1) {
      var current = active[j];
      totalRecorded += current.recorded;
      if (current.span !== null) {
        hasUnrecorded = true;
        unrecordedTotal += current.unrecorded;
      }
      if (current.span !== null && current.span > 0) {
        coverageRecorded += current.recorded;
        coverageSpan += current.span;
      }
      if (current.wakeMinutes !== null && current.sleepMinutes !== null && current.span !== null) {
        avgValidDays += 1;
        avgWakeValues.push(current.wakeMinutes);
        avgSleepValues.push(current.sleepMinutes);
      }
      for (var k = 0; k < current.categories.length; k += 1) {
        var cat = current.categories[k];
        if (!categoryMap.has(cat.name)) {
          var item = { name: cat.name, minutes: 0 };
          categoryMap.set(cat.name, item);
          categories.push(item);
        }
        categoryMap.get(cat.name).minutes += cat.minutes;
      }
    }

    var coverage = coverageSpan > 0 ? coverageRecorded / coverageSpan : null;
    var avgWake = U.averageMinutes(avgWakeValues);
    var avgSleep = U.averageMinutes(avgSleepValues);

    return {
      activeRows: active,
      totalRecorded: totalRecorded,
      unrecordedTotal: unrecordedTotal,
      hasUnrecorded: hasUnrecorded,
      coverage: coverage,
      recordDays: active.length,
      avgWake: avgWake,
      avgSleep: avgSleep,
      avgValidDays: avgValidDays,
      avgExcludedDays: active.length - avgValidDays,
      categories: categories
    };
  }

  function monthlySummary(rows) {
    var months = [];
    for (var m = 1; m <= 12; m += 1) months.push(null);
    for (var i = 0; i < (rows || []).length; i += 1) {
      var row = rows[i];
      var parts = String(row.date).split('-');
      var month = Number(parts[1]);
      if (!month) continue;
      if (!months[month - 1]) months[month - 1] = [];
      months[month - 1].push(row);
    }
    return months.map(function (monthRows, index) {
      return {
        month: index + 1,
        rows: monthRows || [],
        stats: aggregateRows(monthRows || [])
      };
    });
  }

  return {
    buildDayStats: buildDayStats,
    buildRows: buildRows,
    aggregateRows: aggregateRows,
    monthlySummary: monthlySummary,
    groupCategories: groupCategories
  };
});