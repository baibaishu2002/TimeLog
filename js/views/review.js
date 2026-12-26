(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  TL.views = TL.views || {};
  var UI = TL.ui;
  var U = TL.util;
  var D = TL.dates;
  var S = TL.stats;

  function cssVar(name, fallback) {
    try {
      var value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return value || fallback;
    } catch (error) {
      return fallback;
    }
  }

  function mapLimit(items, limit, worker) {
    var index = 0;
    var workers = [];
    var count = Math.min(limit, items.length);
    for (var i = 0; i < count; i += 1) {
      workers.push((async function () {
        while (true) {
          var next = index;
          index += 1;
          if (next >= items.length) return;
          await worker(items[next], next);
        }
      })());
    }
    return Promise.all(workers);
  }

  function reviewView(rootEl, options) {
    var app = TL.app;
    var opts = options || {};
    var saved = app.getReviewState();
    var today = app.getTodayDate();
    var scope = saved.scope || 'day';
    var anchor = saved.anchor || today;
    var requestSeq = 0;
    var contentEl = null;
    var rangeInfo = null;
    var data = null;
    var chartNodes = [];
    var destroyed = false;

    var view = UI.el('section', { class: 'view review-view' });
    var headerEl = UI.el('div', { class: 'review-header' });
    var content = UI.el('div', { class: 'review-content' });
    contentEl = content;
    view.appendChild(headerEl);
    view.appendChild(content);

    function setReviewState() {
      app.setReviewState({ scope: scope, anchor: anchor });
    }

    function range() {
      return D.rangeFor(scope, anchor);
    }

    function renderHeader() {
      UI.clear(headerEl);
      var currentRange = range();
      rangeInfo = {
        range: currentRange,
        label: D.formatRange(scope, currentRange)
      };
      var scopeSwitch = UI.el('div', { class: 'segmented', attrs: { 'aria-label': '复盘范围' } });
      [
        { value: 'day', label: '日' },
        { value: 'week', label: '周' },
        { value: 'month', label: '月' },
        { value: 'year', label: '年' }
      ].forEach(function (item) {
        var button = UI.el('button', {
          class: 'segmented-button' + (scope === item.value ? ' is-active' : ''),
          type: 'button',
          text: item.label,
          'aria-pressed': scope === item.value ? 'true' : 'false'
        });
        button.addEventListener('click', function () {
          if (scope === item.value) return;
          scope = item.value;
          anchor = app.getTodayDate();
          setReviewState();
          loadData();
        });
        scopeSwitch.appendChild(button);
      });

      var prev = UI.el('button', {
        class: 'icon-button date-arrow',
        type: 'button',
        'aria-label': '上一' + ({ day: '天', week: '周', month: '月', year: '年' }[scope])
      }, UI.icon('chevronLeft'));
      prev.addEventListener('click', function () {
        anchor = D.shiftAnchor(scope, anchor, -1);
        setReviewState();
        loadData();
      });
      var next = UI.el('button', {
        class: 'icon-button date-arrow',
        type: 'button',
        'aria-label': '下一' + ({ day: '天', week: '周', month: '月', year: '年' }[scope])
      }, UI.icon('chevronRight'));
      next.addEventListener('click', function () {
        anchor = D.shiftAnchor(scope, anchor, 1);
        setReviewState();
        loadData();
      });
      var todayLabel = { day: '今日', week: '本周', month: '本月', year: '今年' }[scope] || '今日';
      var todayButton = UI.el('button', { class: 'button button-secondary button-small', type: 'button', text: todayLabel });
      todayButton.addEventListener('click', function () {
        anchor = app.getTodayDate();
        setReviewState();
        loadData();
      });

      headerEl.appendChild(
        UI.el('div', { class: 'review-toolbar' }, [
          scopeSwitch,
          UI.el('div', { class: 'review-range' }, [
            prev,
            UI.el('div', { class: 'review-range-text', text: rangeInfo.label }),
            next
          ]),
          todayButton
        ])
      );
      if (typeof opts.onRangeChange === 'function') opts.onRangeChange(scope, anchor);
    }

    function metricCard(label, value, hint, tone) {
      return UI.el('div', { class: 'metric-card' + (tone ? ' metric-' + tone : '') }, [
        UI.el('span', { class: 'metric-label', text: label }),
        UI.el('strong', { class: 'metric-value', text: value }),
        hint ? UI.el('span', { class: 'metric-hint', text: hint }) : null
      ]);
    }

    function metricsForDay(row) {
      var grid = UI.el('div', { class: 'metrics-grid metrics-day' });
      if (row.future) {
        grid.appendChild(metricCard('日期状态', '未来日期', '不计入复盘统计'));
        return grid;
      }
      grid.appendChild(metricCard('记录总时长', U.formatDuration(row.recorded), row.entryCount + ' 条'));
      grid.appendChild(metricCard('条数', String(row.entryCount), '已保存条目'));
      grid.appendChild(metricCard(
        '未记录',
        row.unrecorded === null ? '—' : U.formatDuration(row.unrecorded),
        row.span === null ? '作息不完整' : ''
      ));
      grid.appendChild(metricCard(
        '起床 / 入睡',
        (row.wake || '—') + ' / ' + (row.sleep || '—'),
        row.span === null && row.wake && row.sleep ? '入睡早于起床' : ''
      ));
      grid.appendChild(metricCard(
        '记录覆盖率',
        U.formatPercent(row.coverage),
        row.span === null ? '无法计算' : row.span === 0 ? '起床与入睡相同' : ''
      ));
      return grid;
    }

    function metricsForRange(stats) {
      var grid = UI.el('div', { class: 'metrics-grid' });
      grid.appendChild(metricCard(
        '总时长',
        U.formatDuration(stats.totalRecorded),
        stats.recordDays ? stats.recordDays + ' 天参与统计' : '暂无记录'
      ));
      grid.appendChild(metricCard(
        '记录覆盖率',
        U.formatPercent(stats.coverage),
        stats.coverage === null ? '无有效作息跨度' : ''
      ));
      grid.appendChild(metricCard(
        '记录天数',
        stats.recordDays + ' 天',
        '有作息或条目'
      ));
      var avgText = (U.formatAverageTime(stats.avgWake) || '—') + ' / ' + (U.formatAverageTime(stats.avgSleep) || '—');
      if (stats.avgWake === null && stats.avgSleep === null) avgText = '—';
      grid.appendChild(metricCard(
        '平均作息',
        avgText,
        stats.avgExcludedDays > 0 ? stats.avgExcludedDays + ' 天未参与平均' : '起床 / 入睡'
      ));
      return grid;
    }

    function chartCard(title, hint, bodyNode, extraClass) {
      return UI.el('section', { class: 'card chart-card' + (extraClass ? ' ' + extraClass : '') }, [
        UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon' }, UI.icon('review')),
            UI.el('h2', { text: title })
          ]),
          hint ? UI.el('span', { class: 'card-subtitle', text: hint }) : null
        ]),
        bodyNode
      ]);
    }

    function buildPieData() {
      var categories;
      var unrecorded = null;
      var hasUnrecorded = false;
      if (scope === 'day') {
        var row = data.rows[0];
        if (!row || row.future || !row.hasData) {
          categories = [];
        } else {
          categories = row.categories.slice();
          unrecorded = row.unrecorded;
          hasUnrecorded = row.span !== null;
        }
      } else {
        categories = data.stats.categories.slice();
        unrecorded = data.stats.unrecordedTotal;
        hasUnrecorded = data.stats.hasUnrecorded;
      }
      categories.sort(function (a, b) { return b.minutes - a.minutes; });
      var items = categories.map(function (category) {
        return {
          name: category.name,
          minutes: category.minutes,
          color: app.getCategoryColor(category.name)
        };
      });
      if (hasUnrecorded && unrecorded > 0) {
        items.push({
          name: '未记录',
          minutes: unrecorded,
          color: cssVar('--chart-unrecorded', '#a8b2aa')
        });
      }
      return items;
    }

    function labelForDate(date) {
      if (scope === 'week') return D.weekdayCN(date, true);
      if (scope === 'month') return String(D.fromISO(date).getDate());
      return D.formatShortDateCN(date, false);
    }

    function titleForDate(date) {
      return D.formatDateCN(date);
    }

    function categorySegments(categories, recorded) {
      var segments = [];
      var sum = 0;
      (categories || []).forEach(function (category) {
        var minutes = Math.max(0, Number(category.minutes) || 0);
        if (minutes <= 0) return;
        segments.push({
          name: category.name,
          minutes: minutes,
          color: app.getCategoryColor(category.name)
        });
        sum += minutes;
      });
      var remainder = Math.max(0, (Number(recorded) || 0) - sum);
      if (remainder > 0) {
        segments.push({
          name: '未分类',
          minutes: remainder,
          color: cssVar('--muted-2', '#9a9a9a')
        });
      }
      segments.sort(function (a, b) {
        return b.minutes - a.minutes || a.name.localeCompare(b.name);
      });
      return segments;
    }

    function dailyBarItems() {
      return data.rows.map(function (row) {
        return {
          label: labelForDate(row.date),
          title: titleForDate(row.date),
          minutes: row.recorded,
          segments: categorySegments(row.categories, row.recorded),
          date: row.date,
          future: row.future,
          muted: !row.hasData && !row.future
        };
      });
    }

    function dailyLineItems() {
      return data.rows.map(function (row) {
        return {
          label: labelForDate(row.date),
          title: titleForDate(row.date),
          wake: row.future ? null : row.wakeMinutes,
          sleep: row.future ? null : row.sleepMinutes,
          date: row.date
        };
      });
    }

    function monthlyBarItems() {
      return data.monthly.map(function (entry) {
        var monthStart = data.range.start.slice(0, 4) + '-' + U.pad2(entry.month) + '-01';
        var future = monthStart > app.getTodayDate();
        return {
          label: entry.month + '月',
          title: data.range.start.slice(0, 4) + '年' + entry.month + '月',
          minutes: entry.stats.totalRecorded,
          segments: categorySegments(entry.stats.categories, entry.stats.totalRecorded),
          future: future,
          muted: !future && entry.stats.recordDays === 0
        };
      });
    }

    function monthlyLineItems() {
      var year = data.range.start.slice(0, 4);
      return data.monthly.map(function (entry) {
        return {
          label: entry.month + '月',
          title: year + '年' + entry.month + '月',
          wake: entry.stats.avgWake,
          sleep: entry.stats.avgSleep
        };
      });
    }

    function setRange(nextScope, nextAnchor) {
      if (!D.fromISO(nextAnchor)) return;
      scope = nextScope === 'week' || nextScope === 'month' || nextScope === 'year' ? nextScope : 'day';
      anchor = nextAnchor;
      setReviewState();
      loadData();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function renderCharts() {
      chartNodes.forEach(function (node) { TL.charts.cleanup(node); });
      chartNodes = [];
      if (!data) return;
      var pieNode = document.getElementById('review-pie');
      var pieItems = buildPieData();
      if (pieNode) {
        chartNodes.push(pieNode);
        TL.charts.donut(pieNode, {
          items: pieItems,
          centerLabel: '合计',
          emptyText: '该范围暂无已保存记录',
          hiddenEmptyText: '已隐藏全部类别',
          ariaLabel: rangeInfo.label + ' 分类时长环形图'
        }, {
          toggleable: true
        });
      }
      if (scope === 'week' || scope === 'month') {
        var barNode = document.getElementById('review-bars');
        if (barNode) {
          chartNodes.push(barNode);
          TL.charts.bars(barNode, {
            items: dailyBarItems(),
            ariaLabel: rangeInfo.label + ' 每日记录时长柱状图',
            emptyText: '该范围暂无已保存记录'
          }, {
            minWidth: scope === 'month' ? 560 : 0
          });
        }
        var lineNode = document.getElementById('review-line');
        if (lineNode) {
          chartNodes.push(lineNode);
          TL.charts.line(lineNode, {
            items: dailyLineItems(),
            ariaLabel: rangeInfo.label + ' 每日作息折线图',
            emptyText: '该范围暂无有效作息记录'
          }, { minWidth: scope === 'month' ? 560 : 0 });
        }
      } else if (scope === 'year') {
        var yearBars = document.getElementById('review-bars');
        if (yearBars) {
          chartNodes.push(yearBars);
          TL.charts.bars(yearBars, {
            items: monthlyBarItems(),
            ariaLabel: rangeInfo.label + ' 每月记录时长柱状图',
            emptyText: '该年度暂无已保存记录'
          });
        }
        var yearLine = document.getElementById('review-line');
        if (yearLine) {
          chartNodes.push(yearLine);
          TL.charts.line(yearLine, {
            items: monthlyLineItems(),
            ariaLabel: rangeInfo.label + ' 每月平均作息折线图',
            emptyText: '该年度暂无有效作息记录'
          }, {});
        }
        var heatNode = document.getElementById('review-heatmap');
        if (heatNode) {
          chartNodes.push(heatNode);
          TL.charts.heatmap(heatNode, {
            items: data.rows.map(function (row) {
              return { date: row.date, minutes: row.recorded, future: row.future };
            }),
            ariaLabel: rangeInfo.label + ' 每日记录时长热力图'
          }, { year: Number(data.range.start.slice(0, 4)) });
        }
      }
    }

    function renderContent() {
      UI.clear(contentEl);
      cleanupCharts();
      if (!data) return;

      var topNotes = [];
      if (data.updating) {
        topNotes.push(
          UI.el('div', { class: 'note note-info' }, [
            UI.el('span', { class: 'note-icon' }, UI.el('span', { class: 'spinner spinner-small' })),
            UI.el('div', { class: 'note-body' }, [
              UI.el('p', { class: 'note-text review-sync-text', text: data.syncText || '正在检查文件更新…' })
            ])
          ])
        );
      }
      if (data.errors.length) {
        var errorNote = UI.el('div', { class: 'note note-error' }, [
          UI.el('span', { class: 'note-icon' }, UI.icon('alert')),
          UI.el('div', { class: 'note-body' }, [
            UI.el('p', {
              class: 'note-text',
              text: '有 ' + data.errors.length + ' 个日期的文件读取失败，统计结果可能不完整。'
            })
          ])
        ]);
        var errorDetail = UI.el('button', { class: 'note-action', type: 'button', text: '详情' });
        errorDetail.addEventListener('click', function () {
          UI.showModal({
            title: '文件读取失败',
            message: '以下日期的文件未能读取：',
            details: data.errors.slice(0, 60).map(function (error) {
              return error.date + '：' + (error.message || error.code || '未知错误');
            }),
            actions: [{ label: '知道了', value: true, style: 'primary' }]
          });
        });
        errorNote.querySelector('.note-body').appendChild(errorDetail);
        topNotes.push(errorNote);
      }
      if (data.warnings > 0) {
        topNotes.push(
          UI.el('div', { class: 'note note-info' }, [
            UI.el('span', { class: 'note-icon' }, UI.icon('alert')),
            UI.el('div', { class: 'note-body' }, [
              UI.el('p', { class: 'note-text', text: '有 ' + data.warnings + ' 条文件格式提示，图表按可识别内容统计。' })
            ])
          ])
        );
      }
      if (!data.records.size) {
        topNotes.push(
          UI.el('div', { class: 'note note-info' }, [
            UI.el('span', { class: 'note-icon' }, UI.icon('clock')),
            UI.el('div', { class: 'note-body' }, [
              UI.el('p', { class: 'note-text', text: '该范围暂无已保存的每日文件。复盘不会读取「今日」里未保存的草稿。' })
            ])
          ])
        );
      }
      topNotes.forEach(function (note) { contentEl.appendChild(note); });

      if (scope === 'day') {
        var row = data.rows[0];
        contentEl.appendChild(metricsForDay(row));
        var pieBody = UI.el('div', { class: 'chart-container', id: 'review-pie' });
        var pieCard = chartCard('分类分布', row.future ? '未来日期' : '', pieBody, 'chart-card-pie');
        contentEl.appendChild(pieCard);
      } else {
        contentEl.appendChild(metricsForRange(data.stats));
        var chartsRow = UI.el('div', { class: 'charts-row' });
        var pieBodyRange = UI.el('div', { class: 'chart-container', id: 'review-pie' });
        chartsRow.appendChild(chartCard('分类分布', '', pieBodyRange, 'chart-card-pie'));
        var barBody = UI.el('div', { class: 'chart-container', id: 'review-bars' });
        chartsRow.appendChild(
          chartCard(
            scope === 'year' ? '每月记录时长' : '每日记录时长',
            scope === 'year' ? '每月分类堆叠' : '',
            barBody,
            'chart-card-bars'
          )
        );
        contentEl.appendChild(chartsRow);

        var lineBody = UI.el('div', { class: 'chart-container', id: 'review-line' });
        contentEl.appendChild(
          chartCard(
            scope === 'year' ? '每月平均作息' : '每日作息',
            '',
            lineBody,
            'chart-card-line'
          )
        );

        if (scope === 'year') {
          var heatBody = UI.el('div', { class: 'chart-container', id: 'review-heatmap' });
          contentEl.appendChild(
            chartCard('每日记录热力图', '颜色越深，记录时长越长', heatBody, 'chart-card-heatmap')
          );
        }
      }
      renderCharts();
    }

    function renderLoading(progress, total) {
      UI.clear(contentEl);
      var card = UI.el('div', { class: 'review-loading card' }, [
        UI.el('span', { class: 'spinner' }),
        UI.el('p', { class: 'loading-text', text: '正在读取' + rangeInfo.label + '的已保存记录…' }),
        UI.el('p', { class: 'loading-progress', text: total ? progress + ' / ' + total : '' })
      ]);
      contentEl.appendChild(card);
    }

    function renderStorageEmpty() {
      UI.clear(contentEl);
      var storage = app.getStorage();
      var message = storage.error || (storage.needsPermission ? '需要重新授权数据文件夹。' : '请先选择数据文件夹。');
      var card = UI.el('div', { class: 'review-empty card' }, [
        UI.el('span', { class: 'empty-icon' }, UI.icon('folder')),
        UI.el('h2', { text: '尚未连接已保存记录' }),
        UI.el('p', { text: message }),
        UI.el('p', { class: 'card-hint', text: '复盘只读取已保存的每日 Markdown 文件，不使用未保存草稿。' })
      ]);
      var button = UI.el('button', {
        class: 'button button-primary',
        type: 'button',
        text: storage.backend === 'opfs' ? '去设置查看存储' : '去设置选择文件夹'
      });
      button.addEventListener('click', function () { app.switchView('settings', { push: true }); });
      card.appendChild(button);
      contentEl.appendChild(card);
    }

    function cleanupCharts() {
      chartNodes.forEach(function (node) { TL.charts.cleanup(node); });
      chartNodes = [];
    }

    function metaMatches(cached, meta) {
      if (!cached || !meta) return false;
      var compared = false;
      if (meta.size !== undefined && meta.size !== null) {
        if (cached.size === undefined || cached.size === null) return false;
        if (Number(cached.size) !== Number(meta.size)) return false;
        compared = true;
      }
      if (meta.modified !== undefined && meta.modified !== null) {
        if (cached.modified === undefined || cached.modified === null) return false;
        if (Number(cached.modified) !== Number(meta.modified)) return false;
        compared = true;
      }
      return compared;
    }

    function groupDatesByMonth(dates) {
      var groups = [];
      var byKey = new Map();
      dates.forEach(function (date) {
        var key = date.slice(0, 7);
        var group = byKey.get(key);
        if (!group) {
          group = { key: key, dates: [] };
          byKey.set(key, group);
          groups.push(group);
        }
        group.dates.push(date);
      });
      return groups;
    }

    function buildData(currentRange, values, errors, todayNow, updating, syncText) {
      var records = new Map();
      var warnings = 0;
      values.forEach(function (value, date) {
        if (!value || !value.exists || !value.record) return;
        if (date < currentRange.start || date > currentRange.end) return;
        records.set(date, value.record);
        warnings += (value.warnings || []).length;
      });
      var rows = S.buildRows(currentRange.dates, records, todayNow);
      return {
        range: currentRange,
        records: records,
        errors: errors,
        warnings: warnings,
        rows: rows,
        stats: S.aggregateRows(rows),
        monthly: currentRange.scope === 'year' ? S.monthlySummary(rows) : null,
        updating: !!updating,
        syncText: syncText || ''
      };
    }

    async function loadData() {
      var seq = requestSeq + 1;
      requestSeq = seq;
      var currentRange = range();
      renderHeader();
      var storage = app.getStorage();
      if (!storage.ready) {
        data = null;
        cleanupCharts();
        renderStorageEmpty();
        return;
      }
      var dirId = storage.dirId || 'none';
      var todayNow = app.getTodayDate();
      var targetDates = currentRange.dates.filter(function (date) { return date <= todayNow; });
      cleanupCharts();
      data = null;
      var validDates = new Set(targetDates);
      if (!targetDates.length) {
        data = buildData(currentRange, new Map(), [], todayNow, false, '');
        renderContent();
        return;
      }

      var total = targetDates.length;
      renderLoading(0, total);

      var cachedValues;
      try {
        cachedValues = await app.getCachedRecords(currentRange.start, currentRange.end);
      } catch (error) {
        cachedValues = new Map();
      }
      if (seq !== requestSeq || destroyed) return;

      var values = new Map();
      cachedValues.forEach(function (value, date) {
        if (validDates.has(date) && value && value.exists && value.record) values.set(date, value);
      });
      var errors = new Map();
      function errorList() {
        return Array.from(errors.values()).sort(function (a, b) {
          return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
        });
      }
      var contentShown = false;
      var visualDirty = false;
      var completed = 0;
      var groups = groupDatesByMonth(targetDates);

      function syncText() {
        return '正在检查文件更新… 已检查 ' + completed + ' / ' + total + ' 天';
      }

      function setError(date, error) {
        var previous = errors.get(date);
        if (previous && previous.code === error.code && previous.message === error.message) return;
        errors.set(date, error);
        visualDirty = true;
      }

      function clearError(date) {
        if (errors.delete(date)) visualDirty = true;
      }

      function updateProgressText() {
        if (contentShown) {
          var statusNode = contentEl.querySelector('.review-sync-text');
          if (statusNode) statusNode.textContent = syncText();
          else if (data) data.syncText = syncText();
        } else {
          var progressNode = contentEl.querySelector('.loading-progress');
          if (progressNode) progressNode.textContent = completed + ' / ' + total;
        }
      }

      function showProgressData() {
        data = buildData(currentRange, values, errorList(), todayNow, true, syncText());
        renderContent();
        visualDirty = false;
      }

      if (values.size > 0) {
        showProgressData();
        contentShown = true;
      }

      for (var gi = 0; gi < groups.length; gi += 1) {
        if (seq !== requestSeq || destroyed) return;
        var group = groups[gi];
        var groupDates = group.dates;
        var presentUpdates = new Map();
        var removedDates = [];
        var monthChanged = false;
        var scan;
        try {
          scan = await app.scanReviewMonth(groupDates[0]);
        } catch (error) {
          scan = { ok: false, supported: true, code: 'io', message: error && error.message ? error.message : '扫描目录失败' };
        }
        if (seq !== requestSeq || destroyed) return;
        if (app.getStorage().dirId !== dirId) return;

        function commitPresent(date, result) {
          var previous = values.get(date);
          values.set(date, result);
          presentUpdates.set(date, result);
          if (!previous || previous.hash !== result.hash) {
            monthChanged = true;
            visualDirty = true;
          }
        }

        function commitAbsent(date) {
          if (values.has(date)) {
            values.delete(date);
            removedDates.push(date);
            monthChanged = true;
            visualDirty = true;
          }
        }

        if (scan && scan.ok && scan.supported) {
          var manifest = scan.entries instanceof Map ? scan.entries : new Map();
          var toRead = [];
          var alreadyProcessed = 0;
          groupDates.forEach(function (date) {
            var meta = manifest.get(date);
            if (!meta) {
              commitAbsent(date);
              clearError(date);
              alreadyProcessed += 1;
              return;
            }
            var cached = values.get(date);
            if (cached && metaMatches(cached, meta)) {
              alreadyProcessed += 1;
              return;
            }
            toRead.push({ date: date, meta: meta });
          });
          if (alreadyProcessed) {
            completed += alreadyProcessed;
            updateProgressText();
          }
          if (toRead.length) {
            await mapLimit(toRead, 8, async function (task) {
              if (seq !== requestSeq || destroyed) return;
              var result;
              try {
                result = await app.readReviewRecord(task.date, task.meta);
              } catch (error) {
                result = { ok: false, code: 'io', message: error && error.message ? error.message : '读取失败' };
              }
              if (seq !== requestSeq || destroyed) return;
              if (!result.ok) {
                setError(task.date, { date: task.date, code: result.code, message: result.message });
              } else {
                clearError(task.date);
                if (result.exists) commitPresent(task.date, result);
                else commitAbsent(task.date);
              }
              completed += 1;
              updateProgressText();
            });
          }
        } else if (scan && !scan.ok && (scan.code === 'permission' || scan.code === 'not-ready')) {
          groupDates.forEach(function (date) {
            setError(date, { date: date, code: scan.code, message: scan.message || '读取目录失败' });
          });
          completed += groupDates.length;
          updateProgressText();
        } else {
          await mapLimit(groupDates, 8, async function (date) {
            if (seq !== requestSeq || destroyed) return;
            var result;
            try {
              result = await app.readReviewRecord(date, null);
            } catch (error) {
              result = { ok: false, code: 'io', message: error && error.message ? error.message : '读取失败' };
            }
            if (seq !== requestSeq || destroyed) return;
            if (!result.ok) {
              setError(date, { date: date, code: result.code, message: result.message });
            } else {
              clearError(date);
              if (result.exists) commitPresent(date, result);
              else commitAbsent(date);
            }
            completed += 1;
            updateProgressText();
          });
        }

        if (seq !== requestSeq || destroyed) return;
        if (presentUpdates.size || removedDates.length) {
          try {
            await app.applyReviewChanges(dirId, presentUpdates, removedDates);
          } catch (error) {}
          if (seq !== requestSeq || destroyed) return;
        }

        if (!contentShown) {
          if (values.size > 0) {
            showProgressData();
            contentShown = true;
          }
        } else if (monthChanged) {
          showProgressData();
        } else {
          updateProgressText();
        }
      }

      if (seq !== requestSeq || destroyed) return;
      if (contentShown && !visualDirty) {
        data.updating = false;
        data.syncText = '';
        var syncNote = contentEl.querySelector('.review-sync-text');
        if (syncNote && syncNote.closest) {
          var noteEl = syncNote.closest('.note');
          if (noteEl && noteEl.parentNode) noteEl.parentNode.removeChild(noteEl);
        }
        return;
      }
      var finalErrors = errorList();
      data = buildData(currentRange, values, finalErrors, todayNow, false, '');
      var permissionError = finalErrors.some(function (error) {
        return error.code === 'permission' || error.code === 'not-ready';
      });
      if (permissionError && !data.records.size) {
        renderStorageEmpty();
        return;
      }
      renderContent();
    }

    renderHeader();
    rootEl.appendChild(view);
    loadData();

    function onThemeChange() {
      if (data) renderCharts();
    }

    function onSettingsChange() {
      if (data) renderCharts();
    }

    function onDateChange() {
      loadData();
    }

    return {
      destroy: function () {
        destroyed = true;
        requestSeq += 1;
        chartNodes.forEach(function (node) { TL.charts.cleanup(node); });
        chartNodes = [];
      },
      setRange: setRange,
      onThemeChange: onThemeChange,
      onSettingsChange: onSettingsChange,
      onDateChange: onDateChange,
      onTimerTick: function () {},
      onResize: function () {}
    };
  }

  TL.views.review = { mount: reviewView };
})(typeof window !== 'undefined' ? window : globalThis);