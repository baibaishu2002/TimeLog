(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  var U = TL.util;
  var UI = TL.ui;
  var D = TL.dates;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function svgEl(tag, attrs, text) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (attrs[key] !== undefined && attrs[key] !== null) node.setAttribute(key, attrs[key]);
      });
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function cleanup(container) {
    if (!container) return;
    if (typeof container.__tlChartCleanup === 'function') {
      try {
        container.__tlChartCleanup();
      } catch (error) {}
    }
    container.__tlChartCleanup = null;
    UI.clear(container);
  }

  function shortDuration(minutes) {
    var value = Math.max(0, Math.round(minutes || 0));
    var hours = Math.floor(value / 60);
    var mins = value % 60;
    if (hours > 0 && mins > 0) return hours + 'h' + U.pad2(mins);
    if (hours > 0) return hours + 'h';
    return mins + 'm';
  }

  function niceMax(value) {
    var target = Math.max(60, value || 0);
    var steps = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720, 960, 1200, 1440];
    for (var i = 0; i < steps.length; i += 1) {
      if (steps[i] * 4 >= target) return steps[i] * 4;
    }
    return Math.ceil(target / 240) * 240;
  }

  function createTooltip(frame) {
    var tip = UI.el('div', { class: 'chart-tooltip', attrs: { 'aria-hidden': 'true' } });
    frame.appendChild(tip);
    var visible = false;

    function show(event, title, lines) {
      UI.clear(tip);
      tip.appendChild(UI.el('div', { class: 'chart-tip-title', text: title }));
      (lines || []).forEach(function (line) {
        tip.appendChild(
          UI.el('div', { class: 'chart-tip-row' }, [
            UI.el('span', { class: 'chart-tip-label', text: line.label }),
            UI.el('span', { class: 'chart-tip-value', text: line.value })
          ])
        );
      });
      tip.classList.add('is-visible');
      visible = true;
      tip.style.left = '0px';
      tip.style.top = '0px';
      var rect = frame.getBoundingClientRect();
      var x = event.clientX - rect.left + 14;
      var y = event.clientY - rect.top + 14;
      var width = tip.offsetWidth;
      var height = tip.offsetHeight;
      x = Math.min(Math.max(6, x), Math.max(6, rect.width - width - 6));
      y = Math.min(Math.max(6, y), Math.max(6, rect.height - height - 6));
      tip.style.left = x + 'px';
      tip.style.top = y + 'px';
    }

    function hide() {
      if (!visible) return;
      visible = false;
      tip.classList.remove('is-visible');
    }

    return { show: show, hide: hide };
  }

  function mountChart(container, draw) {
    cleanup(container);
    var scroll = UI.el('div', { class: 'chart-scroll' });
    var frame = UI.el('div', { class: 'chart-frame' });
    scroll.appendChild(frame);
    container.appendChild(scroll);

    var currentHide = function () {};
    var result = draw(frame);
    currentHide = result && result.hideTip ? result.hideTip : function () {};
    var observedSize = container.clientWidth + 'x' + container.clientHeight;

    var onDocumentPointer = function (event) {
      if (!frame.contains(event.target)) currentHide();
    };
    var onWindowScroll = function () { currentHide(); };
    document.addEventListener('pointerdown', onDocumentPointer, true);
    window.addEventListener('scroll', onWindowScroll, { passive: true });

    var redraw = U.debounce(function () {
      if (!container.isConnected) return;
      var nextSize = container.clientWidth + 'x' + container.clientHeight;
      if (nextSize === observedSize) return;
      observedSize = nextSize;
      UI.clear(frame);
      var next = draw(frame);
      currentHide = next && next.hideTip ? next.hideTip : function () {};
    }, 140);

    var observer = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(redraw);
      observer.observe(container);
    } else {
      window.addEventListener('resize', redraw);
    }

    container.__tlChartCleanup = function () {
      if (observer) observer.disconnect();
      else window.removeEventListener('resize', redraw);
      document.removeEventListener('pointerdown', onDocumentPointer, true);
      window.removeEventListener('scroll', onWindowScroll);
    };
  }

  function chartWidth(container, minWidth) {
    return Math.max(300, container.clientWidth || 0, minWidth || 0);
  }

  function renderDonut(container, data, opts) {
    mountChart(container, function (frame) {
      var items = (data.items || []).filter(function (item) { return Number(item.minutes) > 0; });
      var total = items.reduce(function (sum, item) { return sum + Math.max(0, Number(item.minutes) || 0); }, 0);
      var tip = createTooltip(frame);
      var layout = UI.el('div', { class: 'donut-layout' });
      var svgWrap = UI.el('div', { class: 'donut-svg-wrap' });
      var legend = UI.el('div', { class: 'donut-legend' });
      layout.appendChild(svgWrap);
      layout.appendChild(legend);
      frame.appendChild(layout);

      frame.addEventListener('pointerleave', tip.hide);

      if (!items.length || total <= 0) {
        svgWrap.appendChild(UI.el('div', { class: 'chart-empty', text: (data && data.emptyText) || '该范围暂无记录' }));
        return { hideTip: tip.hide };
      }

      var size = 240;
      var cx = size / 2;
      var cy = size / 2;
      var outer = 92;
      var inner = 58;
      var svg = svgEl('svg', {
        viewBox: '0 0 ' + size + ' ' + size,
        role: 'img',
        'aria-label': (data && data.ariaLabel) || '分类时长环形图'
      });
      var startAngle = -Math.PI / 2;
      var slices = [];
      var legendButtons = [];
      var pinned = (opts && opts.pinnedName) || null;
      var hovered = null;

      function polar(radius, angle) {
        return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
      }

      function arcPath(a1, a2) {
        var p1 = polar(outer, a1);
        var p2 = polar(outer, a2);
        var p3 = polar(inner, a2);
        var p4 = polar(inner, a1);
        var large = a2 - a1 > Math.PI ? 1 : 0;
        return (
          'M ' + p1.x + ' ' + p1.y +
          ' A ' + outer + ' ' + outer + ' 0 ' + large + ' 1 ' + p2.x + ' ' + p2.y +
          ' L ' + p3.x + ' ' + p3.y +
          ' A ' + inner + ' ' + inner + ' 0 ' + large + ' 0 ' + p4.x + ' ' + p4.y + ' Z'
        );
      }

      function applyHighlight() {
        var active = pinned || hovered;
        slices.forEach(function (entry) {
          var isActive = active === entry.name;
          entry.el.classList.toggle('is-active', isActive);
          entry.el.classList.toggle('is-dimmed', !!pinned && pinned !== entry.name);
        });
        legendButtons.forEach(function (entry) {
          var isActive = active === entry.name;
          entry.el.classList.toggle('is-active', isActive);
          entry.el.classList.toggle('is-dimmed', !!pinned && pinned !== entry.name);
          entry.el.classList.toggle('is-pinned', pinned === entry.name);
        });
      }

      if (items.length === 1) {
        var only = items[0];
        var ring = svgEl('circle', {
          cx: cx,
          cy: cy,
          r: (outer + inner) / 2,
          'fill-rule': 'evenodd',
          class: 'donut-slice',
          style: 'fill:' + only.color
        });
        ring.setAttribute('stroke', only.color);
        ring.setAttribute('stroke-width', outer - inner);
        ring.setAttribute('fill', 'none');
        svg.appendChild(ring);
        slices.push({ name: only.name, el: ring });
      } else {
        items.forEach(function (item) {
          var angle = (Math.max(0, item.minutes) / total) * Math.PI * 2;
          var endAngle = startAngle + angle;
          var path = svgEl('path', {
            d: arcPath(startAngle, endAngle),
            class: 'donut-slice',
            style: 'fill:' + item.color
          });
          svg.appendChild(path);
          slices.push({ name: item.name, el: path });
          startAngle = endAngle;
        });
      }

      var centerValue = svgEl('text', {
        x: cx,
        y: cy - 2,
        'text-anchor': 'middle',
        class: 'donut-center-value'
      }, U.formatDuration(total));
      var centerLabel = svgEl('text', {
        x: cx,
        y: cy + 20,
        'text-anchor': 'middle',
        class: 'donut-center-label'
      }, (data && data.centerLabel) || '总时长');
      svg.appendChild(centerValue);
      svg.appendChild(centerLabel);
      svgWrap.appendChild(svg);

      function bindSlice(entry) {
        var item = items.filter(function (candidate) { return candidate.name === entry.name; })[0];
        entry.el.addEventListener('pointerenter', function () {
          hovered = entry.name;
          applyHighlight();
        });
        entry.el.addEventListener('pointerleave', function () {
          hovered = null;
          applyHighlight();
          tip.hide();
        });
        entry.el.addEventListener('pointermove', function (event) {
          tip.show(event, entry.name, [
            { label: '时长', value: U.formatDuration(item.minutes) },
            { label: '占比', value: U.formatPercent(item.minutes / total) }
          ]);
        });
        entry.el.addEventListener('pointerdown', function (event) {
          tip.show(event, entry.name, [
            { label: '时长', value: U.formatDuration(item.minutes) },
            { label: '占比', value: U.formatPercent(item.minutes / total) }
          ]);
        });
      }

      slices.forEach(bindSlice);
      applyHighlight();

      (data.items || []).forEach(function (item) {
        var minutes = Math.max(0, Number(item.minutes) || 0);
        var button = UI.el('button', {
          class: 'legend-item',
          type: 'button',
          attrs: { 'aria-pressed': pinned === item.name ? 'true' : 'false' }
        }, [
          UI.el('span', { class: 'legend-dot', style: { background: item.color } }),
          UI.el('span', { class: 'legend-name', text: item.name }),
          UI.el('span', { class: 'legend-value', text: U.formatDuration(minutes) + ' · ' + U.formatPercent(total ? minutes / total : 0) })
        ]);
        button.addEventListener('pointerenter', function () {
          if (!pinned) {
            hovered = item.name;
            applyHighlight();
          }
        });
        button.addEventListener('pointerleave', function () {
          if (!pinned) {
            hovered = null;
            applyHighlight();
          }
        });
        button.addEventListener('click', function () {
          pinned = pinned === item.name ? null : item.name;
          hovered = null;
          applyHighlight();
          legendButtons.forEach(function (entry) {
            var active = pinned === entry.name;
            if (entry.el.setAttribute) entry.el.setAttribute('aria-pressed', active ? 'true' : 'false');
          });
          if (opts && typeof opts.onPin === 'function') opts.onPin(pinned);
        });
        legend.appendChild(button);
        legendButtons.push({ name: item.name, el: button });
      });

      applyHighlight();
      return { hideTip: tip.hide };
    });
  }

  function renderBars(container, data, opts) {
    var options = opts || {};
    mountChart(container, function (frame) {
      var width = chartWidth(container, options.minWidth);
      var height = options.height || 230;
      var left = 46;
      var right = 14;
      var top = 18;
      var bottom = 34;
      var plotW = Math.max(40, width - left - right);
      var plotH = height - top - bottom;
      var items = data.items || [];
      var maxValue = 0;
      items.forEach(function (item) { maxValue = Math.max(maxValue, Number(item.minutes) || 0); });
      var yMax = niceMax(maxValue);
      var tip = createTooltip(frame);
      var svg = svgEl('svg', {
        viewBox: '0 0 ' + width + ' ' + height,
        width: width,
        height: height,
        role: 'img',
        'aria-label': (data && data.ariaLabel) || '时长柱状图'
      });
      frame.appendChild(svg);
      frame.style.minWidth = width + 'px';

      for (var g = 0; g <= 4; g += 1) {
        var y = top + (plotH * g) / 4;
        var value = yMax * (1 - g / 4);
        svg.appendChild(svgEl('line', { x1: left, y1: y, x2: left + plotW, y2: y, class: 'chart-grid-line' }));
        svg.appendChild(svgEl('text', {
          x: left - 8,
          y: y + 4,
          'text-anchor': 'end',
          class: 'chart-axis-text'
        }, shortDuration(value)));
      }
      svg.appendChild(svgEl('line', {
        x1: left,
        y1: top + plotH,
        x2: left + plotW,
        y2: top + plotH,
        class: 'chart-baseline'
      }));

      var count = Math.max(1, items.length);
      var colW = plotW / count;
      var showEvery = count <= 12 ? 1 : count <= 16 ? 2 : 5;
      var barW = Math.min(34, Math.max(4, colW * 0.62));
      var hasValue = false;
      var touchArmedIndex = -1;
      var touchArmedAt = 0;

      items.forEach(function (item, index) {
        var minutes = Math.max(0, Number(item.minutes) || 0);
        var xCenter = left + colW * (index + 0.5);
        var barH = (minutes / yMax) * plotH;
        var y = top + plotH - barH;
        var barClass = 'chart-bar';
        if (item.future) barClass += ' is-future';
        if (item.muted) barClass += ' is-muted';
        if (minutes <= 0) barClass += ' is-zero';
        var rect = svgEl('rect', {
          x: xCenter - barW / 2,
          y: minutes > 0 ? y : top + plotH - 2,
          width: barW,
          height: minutes > 0 ? Math.max(1, barH) : 2,
          rx: 3,
          class: barClass
        });
        svg.appendChild(rect);
        if (minutes > 0 && !item.future) hasValue = true;

        var hit = svgEl('rect', {
          x: left + colW * index,
          y: top,
          width: colW,
          height: plotH,
          class: 'chart-hit'
        });
        svg.appendChild(hit);

        var tooltipTitle = item.title || item.label || '';
        var lines = [
          { label: item.future ? '状态' : '记录', value: item.future ? '未来日期' : U.formatDuration(minutes) }
        ];
        var pressed = false;
        var moved = false;
        var startX = 0;
        var startY = 0;

        hit.addEventListener('pointerenter', function () {
          rect.classList.add('is-hover');
        });
        hit.addEventListener('pointerleave', function () {
          rect.classList.remove('is-hover');
          tip.hide();
        });
        hit.addEventListener('pointermove', function (event) {
          tip.show(event, tooltipTitle, lines);
          if (event.pointerType === 'touch' && pressed) {
            if (Math.abs(event.clientX - startX) > 8 || Math.abs(event.clientY - startY) > 8) moved = true;
          }
        });
        hit.addEventListener('pointerdown', function (event) {
          pressed = true;
          moved = false;
          startX = event.clientX;
          startY = event.clientY;
          tip.show(event, tooltipTitle, lines);
        });
        hit.addEventListener('pointerup', function (event) {
          if (!pressed) return;
          pressed = false;
          if (Math.abs(event.clientX - startX) > 8 || Math.abs(event.clientY - startY) > 8) moved = true;
          if (moved || !options.selectable || !item.date || typeof options.onSelect !== 'function') return;
          if (event.pointerType !== 'mouse') {
            // 触摸/触控笔：第一次点按查看数值，再次点按同一天进入日复盘。
            var now = Date.now();
            if (touchArmedIndex === index && now - touchArmedAt < 2500) {
              touchArmedIndex = -1;
              touchArmedAt = 0;
              tip.hide();
              options.onSelect(item.date);
            } else {
              touchArmedIndex = index;
              touchArmedAt = now;
              tip.show(event, tooltipTitle, lines);
            }
            return;
          }
          tip.hide();
          options.onSelect(item.date);
        });
        hit.addEventListener('pointercancel', function () {
          pressed = false;
        });

        if (index % showEvery === 0 || index === count - 1) {
          svg.appendChild(svgEl('text', {
            x: xCenter,
            y: height - 12,
            'text-anchor': 'middle',
            class: 'chart-axis-text chart-x-label'
          }, item.label || ''));
        }
      });

      if (!hasValue) {
        svg.appendChild(svgEl('text', {
          x: left + plotW / 2,
          y: top + plotH / 2,
          'text-anchor': 'middle',
          class: 'chart-empty-svg'
        }, (data && data.emptyText) || '该范围暂无已保存记录'));
      }

      return { hideTip: tip.hide };
    });
  }

  function renderLine(container, data, opts) {
    var options = opts || {};
    mountChart(container, function (frame) {
      var width = chartWidth(container, options.minWidth);
      var height = options.height || 240;
      var left = 46;
      var right = 16;
      var top = 18;
      var bottom = 34;
      var plotW = Math.max(40, width - left - right);
      var plotH = height - top - bottom;
      var items = data.items || [];
      var tip = createTooltip(frame);
      var svg = svgEl('svg', {
        viewBox: '0 0 ' + width + ' ' + height,
        width: width,
        height: height,
        role: 'img',
        'aria-label': (data && data.ariaLabel) || '作息折线图'
      });
      frame.appendChild(svg);
      frame.style.minWidth = width + 'px';

      var legend = UI.el('div', { class: 'line-legend' }, [
        UI.el('span', { class: 'line-legend-item' }, [
          UI.el('span', { class: 'line-dot line-dot-wake' }),
          UI.el('span', { text: '起床' })
        ]),
        UI.el('span', { class: 'line-legend-item' }, [
          UI.el('span', { class: 'line-dot line-dot-sleep' }),
          UI.el('span', { text: '入睡' })
        ])
      ]);
      frame.insertBefore(legend, svg);

      var yTicks = [
        { value: 0, label: '0:00' },
        { value: 360, label: '6:00' },
        { value: 720, label: '12:00' },
        { value: 1080, label: '18:00' },
        { value: 1440, label: '24:00' }
      ];
      yTicks.forEach(function (tick) {
        var y = top + plotH - (tick.value / 1440) * plotH;
        svg.appendChild(svgEl('line', { x1: left, y1: y, x2: left + plotW, y2: y, class: 'chart-grid-line' }));
        svg.appendChild(svgEl('text', {
          x: left - 8,
          y: y + 4,
          'text-anchor': 'end',
          class: 'chart-axis-text'
        }, tick.label));
      });

      var count = Math.max(1, items.length);
      var colW = plotW / count;
      var showEvery = count <= 12 ? 1 : count <= 16 ? 2 : 5;
      var hasPoint = false;

      function drawSeries(key, className) {
        var segment = [];
        function flush() {
          if (segment.length > 1) {
            var d = segment.map(function (point, index) {
              return (index === 0 ? 'M' : 'L') + point.x + ' ' + point.y;
            }).join(' ');
            svg.appendChild(svgEl('path', { d: d, class: 'line-path ' + className }));
          }
          if (segment.length === 1) {
            svg.appendChild(svgEl('circle', {
              cx: segment[0].x,
              cy: segment[0].y,
              r: 3,
              class: 'line-point ' + className
            }));
          }
          segment = [];
        }
        items.forEach(function (item, index) {
          var value = item[key];
          if (value === null || value === undefined || !Number.isFinite(Number(value))) {
            flush();
            return;
          }
          var x = left + colW * (index + 0.5);
          var y = top + plotH - (Number(value) / 1440) * plotH;
          segment.push({ x: x, y: y });
          hasPoint = true;
        });
        flush();
      }

      drawSeries('wake', 'line-wake');
      drawSeries('sleep', 'line-sleep');

      items.forEach(function (item, index) {
        var x = left + colW * (index + 0.5);
        var hit = svgEl('rect', {
          x: left + colW * index,
          y: top,
          width: colW,
          height: plotH,
          class: 'chart-hit'
        });
        svg.appendChild(hit);
        var tooltipTitle = item.title || item.label || '';
        var lines = [
          { label: '起床', value: Number.isFinite(Number(item.wake)) ? U.formatTime(item.wake) : '—' },
          { label: '入睡', value: Number.isFinite(Number(item.sleep)) ? U.formatTime(item.sleep) : '—' }
        ];
        hit.addEventListener('pointerenter', function (event) { tip.show(event, tooltipTitle, lines); });
        hit.addEventListener('pointermove', function (event) {
          tip.show(event, tooltipTitle, lines);
        });
        hit.addEventListener('pointerleave', function () { tip.hide(); });
        hit.addEventListener('pointerdown', function (event) { tip.show(event, tooltipTitle, lines); });

        if (index % showEvery === 0 || index === count - 1) {
          svg.appendChild(svgEl('text', {
            x: x,
            y: height - 12,
            'text-anchor': 'middle',
            class: 'chart-axis-text chart-x-label'
          }, item.label || ''));
        }
      });

      if (!hasPoint) {
        svg.appendChild(svgEl('text', {
          x: left + plotW / 2,
          y: top + plotH / 2,
          'text-anchor': 'middle',
          class: 'chart-empty-svg'
        }, (data && data.emptyText) || '该范围暂无有效作息记录'));
      }

      return { hideTip: tip.hide };
    });
  }

  function renderHeatmap(container, data, opts) {
    var options = opts || {};
    mountChart(container, function (frame) {
      var items = data.items || [];
      var year = options.year || new Date().getFullYear();
      var start = year + '-01-01';
      var end = year + '-12-31';
      var gridStart = D.weekStartISO(start);
      var gridEnd = D.addDays(D.weekStartISO(end), 6);
      var allDates = D.datesBetween(gridStart, gridEnd);
      var weeks = Math.ceil(allDates.length / 7);
      var cell = 12;
      var gap = 2;
      var step = cell + gap;
      var left = 34;
      var top = 24;
      var width = left + weeks * step + 12;
      var height = top + 7 * step + 12;
      var tip = createTooltip(frame);
      var svg = svgEl('svg', {
        viewBox: '0 0 ' + width + ' ' + height,
        width: width,
        height: height,
        role: 'img',
        'aria-label': (data && data.ariaLabel) || year + ' 年每日记录热力图'
      });
      frame.appendChild(svg);
      frame.style.minWidth = width + 'px';

      var byDate = new Map();
      items.forEach(function (item) { byDate.set(item.date, item); });

      var monthLabels = [];
      for (var m = 1; m <= 12; m += 1) {
        var first = year + '-' + U.pad2(m) + '-01';
        var firstIndex = allDates.indexOf(first);
        var col = firstIndex >= 0 ? Math.floor(firstIndex / 7) : 0;
        monthLabels.push({ month: m, col: col });
      }
      var lastLabelX = -100;
      monthLabels.forEach(function (entry) {
        var x = left + entry.col * step;
        if (x - lastLabelX < 25) return;
        svg.appendChild(svgEl('text', {
          x: x,
          y: 14,
          class: 'heat-month'
        }, entry.month + '月'));
        lastLabelX = x;
      });

      var weekdayLabels = [
        { row: 0, text: '一' },
        { row: 2, text: '三' },
        { row: 4, text: '五' }
      ];
      weekdayLabels.forEach(function (entry) {
        svg.appendChild(svgEl('text', {
          x: left - 8,
          y: top + entry.row * step + cell - 1,
          'text-anchor': 'end',
          class: 'heat-weekday'
        }, entry.text));
      });

      var todayIso = D.todayISO();
      function showCell(event, dateIso) {
        var item = byDate.get(dateIso) || { minutes: 0, future: dateIso > todayIso };
        var minutes = Math.max(0, Number(item.minutes) || 0);
        tip.show(event, D.formatDateCN(dateIso, { withYear: true, withWeekday: false }), [
          { label: '记录', value: item.future ? '未来日期' : U.formatDuration(minutes) }
        ]);
      }
      function cellDate(event) {
        var target = event && event.target;
        return target && typeof target.getAttribute === 'function' ? target.getAttribute('data-date') : null;
      }
      svg.addEventListener('pointerover', function (event) {
        var date = cellDate(event);
        if (date) showCell(event, date);
      });
      svg.addEventListener('pointermove', function (event) {
        var date = cellDate(event);
        if (date) showCell(event, date);
        else tip.hide();
      });
      svg.addEventListener('pointerleave', function () { tip.hide(); });
      svg.addEventListener('pointerdown', function (event) {
        var date = cellDate(event);
        if (date) showCell(event, date);
      });

      for (var dayIndex = 0; dayIndex < allDates.length; dayIndex += 1) {
        var dateIso = allDates[dayIndex];
        if (dateIso < start || dateIso > end) continue;
        var offsetCol = Math.floor(dayIndex / 7);
        var row = dayIndex % 7;
        var item = byDate.get(dateIso) || { minutes: 0, future: dateIso > todayIso };
        var minutes = Math.max(0, Number(item.minutes) || 0);
        var level = 0;
        if (minutes > 0 && minutes < 60) level = 1;
        else if (minutes >= 60 && minutes < 180) level = 2;
        else if (minutes >= 180 && minutes < 360) level = 3;
        else if (minutes >= 360 && minutes < 480) level = 4;
        else if (minutes >= 480) level = 5;
        svg.appendChild(svgEl('rect', {
          x: left + offsetCol * step,
          y: top + row * step,
          width: cell,
          height: cell,
          rx: 3,
          'data-date': dateIso,
          class: 'heat-cell hl-' + level + (item.future ? ' is-future' : '')
        }));
      }

      var legend = UI.el('div', { class: 'heat-legend' }, [
        UI.el('span', { class: 'heat-legend-label', text: '少' }),
        UI.el('span', { class: 'heat-legend-cell hl-0' }),
        UI.el('span', { class: 'heat-legend-cell hl-1' }),
        UI.el('span', { class: 'heat-legend-cell hl-2' }),
        UI.el('span', { class: 'heat-legend-cell hl-3' }),
        UI.el('span', { class: 'heat-legend-cell hl-4' }),
        UI.el('span', { class: 'heat-legend-cell hl-5' }),
        UI.el('span', { class: 'heat-legend-label', text: '多' })
      ]);
      frame.appendChild(legend);

      return { hideTip: tip.hide };
    });
  }

  TL.charts = {
    donut: renderDonut,
    bars: renderBars,
    line: renderLine,
    heatmap: renderHeatmap,
    cleanup: cleanup
  };
})(typeof window !== 'undefined' ? window : globalThis);