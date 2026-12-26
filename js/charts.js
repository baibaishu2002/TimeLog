(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  var U = TL.util;
  var UI = TL.ui;
  var D = TL.dates;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var clipSeq = 0;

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
            UI.el('span', { class: 'chart-tip-label' }, [
              line.color ? UI.el('span', { class: 'chart-tip-dot', style: { background: line.color } }) : null,
              UI.el('span', { text: line.label })
            ]),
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
    var options = opts || {};
    var toggleable = !!options.toggleable;
    var hiddenKey = (data && data.ariaLabel) || '';
    if (toggleable && container.__tlDonutHiddenFor !== hiddenKey) {
      container.__tlDonutHidden = {};
      container.__tlDonutHiddenFor = hiddenKey;
    }
    var hiddenNames = toggleable ? (container.__tlDonutHidden || (container.__tlDonutHidden = {})) : null;

    mountChart(container, function (frame) {
      var formatDuration = options && typeof options.formatDuration === 'function' ? options.formatDuration : U.formatDuration;
      var allItems = (data.items || []).filter(function (item) { return Number(item.minutes) > 0; });
      var items = [];
      var total = 0;
      var tip = createTooltip(frame);
      var layout = UI.el('div', {
        class: 'donut-layout' + (data && data.legendMode === 'list' ? ' donut-layout-list' : '')
      });
      var svgWrap = UI.el('div', { class: 'donut-svg-wrap' });
      var legend = UI.el('div', { class: 'donut-legend' });
      layout.appendChild(svgWrap);
      layout.appendChild(legend);
      frame.appendChild(layout);
      frame.addEventListener('pointerleave', tip.hide);

      if (!allItems.length) {
        svgWrap.appendChild(UI.el('div', { class: 'chart-empty', text: (data && data.emptyText) || '该范围暂无记录' }));
        return { hideTip: tip.hide };
      }

      var size = 240;
      var cx = size / 2;
      var cy = size / 2;
      var outer = 92;
      var inner = 58;
      var slices = [];
      var legendButtons = [];
      var pinned = toggleable ? null : (options && options.pinnedName) || null;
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

      function bindSlice(entry) {
        var item = items.filter(function (candidate) { return candidate.name === entry.name; })[0];
        if (!item) return;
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
            { label: '时长', value: formatDuration(item.minutes) },
            { label: '占比', value: U.formatPercent(item.minutes / total) }
          ]);
        });
        entry.el.addEventListener('pointerdown', function (event) {
          tip.show(event, entry.name, [
            { label: '时长', value: formatDuration(item.minutes) },
            { label: '占比', value: U.formatPercent(item.minutes / total) }
          ]);
        });
      }

      function renderSlices() {
        UI.clear(svgWrap);
        slices = [];
        if (!items.length || total <= 0) {
          svgWrap.appendChild(UI.el('div', {
            class: 'chart-empty',
            text: (data && data.hiddenEmptyText) || '已隐藏全部类别'
          }));
          return;
        }
        var svg = svgEl('svg', {
          viewBox: '0 0 ' + size + ' ' + size,
          role: 'img',
          'aria-label': (data && data.ariaLabel) || '分类时长环形图'
        });
        var startAngle = -Math.PI / 2;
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
        var centerLabelText = data && data.centerLabel !== undefined ? data.centerLabel : '总时长';
        var centerValueText = data && data.centerValue !== undefined ? data.centerValue : U.formatDuration(total);
        var centerValue = svgEl('text', {
          x: cx,
          y: centerLabelText ? cy - 2 : cy + 7,
          'text-anchor': 'middle',
          class: 'donut-center-value'
        }, centerValueText);
        svg.appendChild(centerValue);
        if (centerLabelText) {
          var centerLabel = svgEl('text', {
            x: cx,
            y: cy + 20,
            'text-anchor': 'middle',
            class: 'donut-center-label'
          }, centerLabelText);
          svg.appendChild(centerLabel);
        }
        svgWrap.appendChild(svg);
        slices.forEach(bindSlice);
      }

      function refresh() {
        items = toggleable
          ? allItems.filter(function (item) { return !hiddenNames[item.name]; })
          : allItems;
        total = items.reduce(function (sum, item) { return sum + Math.max(0, Number(item.minutes) || 0); }, 0);
        renderSlices();
        legendButtons.forEach(function (entry) {
          var isHidden = !!(toggleable && hiddenNames[entry.name]);
          entry.el.classList.toggle('is-off', isHidden);
          entry.el.setAttribute('aria-pressed', toggleable
            ? (isHidden ? 'false' : 'true')
            : (pinned === entry.name ? 'true' : 'false'));
          if (toggleable) entry.el.setAttribute('title', isHidden ? '点击显示' : '点击隐藏');
          if (entry.valueEl) {
            entry.valueEl.textContent = toggleable && isHidden
              ? '—'
              : U.formatPercent(total ? entry.minutes / total : 0);
          }
        });
        applyHighlight();
      }

      allItems.forEach(function (item) {
        var minutes = Math.max(0, Number(item.minutes) || 0);
        var valueEl = UI.el('span', { class: 'legend-value', text: '' });
        var button = UI.el('button', {
          class: 'legend-item',
          type: 'button',
          attrs: {
            'aria-pressed': toggleable ? 'true' : 'false',
            title: toggleable ? '点击隐藏' : null
          }
        }, [
          UI.el('span', { class: 'legend-dot', style: { background: item.color } }),
          UI.el('span', { class: 'legend-name', text: item.name }),
          UI.el('span', { class: 'legend-duration', text: formatDuration(minutes) }),
          valueEl
        ]);
        button.addEventListener('pointerenter', function () {
          if (toggleable && hiddenNames[item.name]) return;
          if (!pinned) {
            hovered = item.name;
            applyHighlight();
          }
        });
        button.addEventListener('pointerleave', function () {
          if (toggleable && hiddenNames[item.name]) return;
          if (!pinned) {
            hovered = null;
            applyHighlight();
          }
        });
        button.addEventListener('click', function () {
          if (toggleable) {
            if (hiddenNames[item.name]) delete hiddenNames[item.name];
            else hiddenNames[item.name] = true;
            hovered = null;
            tip.hide();
            refresh();
            return;
          }
          pinned = pinned === item.name ? null : item.name;
          hovered = null;
          applyHighlight();
          legendButtons.forEach(function (entry) {
            var active = pinned === entry.name;
            if (entry.el.setAttribute) entry.el.setAttribute('aria-pressed', active ? 'true' : 'false');
          });
          if (options && typeof options.onPin === 'function') options.onPin(pinned);
        });
        legend.appendChild(button);
        legendButtons.push({ name: item.name, minutes: minutes, el: button, valueEl: valueEl });
      });

      refresh();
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
      var defs = svgEl('defs');
      svg.appendChild(defs);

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

      items.forEach(function (item, index) {
        var minutes = Math.max(0, Number(item.minutes) || 0);
        var xCenter = left + colW * (index + 0.5);
        var barH = (minutes / yMax) * plotH;
        var y = top + plotH - barH;
        var barNode;
        var segments = Array.isArray(item.segments)
          ? item.segments.filter(function (seg) { return Number(seg.minutes) > 0; })
          : [];
        var stacked = segments.length > 0 && minutes > 0 && !item.future && !item.muted;
        if (stacked) {
          var segTotal = segments.reduce(function (sum, seg) {
            return sum + Math.max(0, Number(seg.minutes) || 0);
          }, 0);
          var clipId = 'tl-bar-clip-' + (++clipSeq);
          var clipH = Math.max(1, barH);
          var clipPath = svgEl('clipPath', { id: clipId });
          clipPath.appendChild(svgEl('rect', {
            x: xCenter - barW / 2,
            y: top + plotH - clipH,
            width: barW,
            height: clipH,
            rx: 3
          }));
          defs.appendChild(clipPath);
          var group = svgEl('g', { class: 'chart-bar-group', 'clip-path': 'url(#' + clipId + ')' });
          var cursorY = top + plotH;
          segments.forEach(function (seg) {
            var segMinutes = Math.max(0, Number(seg.minutes) || 0);
            var portion = minutes * (segMinutes / segTotal);
            var segH = (portion / yMax) * plotH;
            var segY = cursorY - segH;
            group.appendChild(svgEl('rect', {
              x: xCenter - barW / 2,
              y: segY,
              width: barW,
              height: Math.max(0.6, segH),
              style: 'fill:' + (seg.color || 'var(--accent)')
            }));
            cursorY = segY;
          });
          svg.appendChild(group);
          barNode = group;
        } else {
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
          barNode = rect;
        }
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
        var lines = [];
        if (item.future) {
          lines.push({ label: '状态', value: '未来日期' });
        } else {
          lines.push({ label: '记录', value: U.formatDuration(minutes) });
          if (Array.isArray(item.segments)) {
            item.segments.forEach(function (seg) {
              var segMinutes = Math.max(0, Number(seg.minutes) || 0);
              if (segMinutes <= 0) return;
              lines.push({ label: seg.name, value: U.formatDuration(segMinutes), color: seg.color });
            });
          }
        }
        hit.addEventListener('pointerenter', function () {
          barNode.classList.add('is-hover');
        });
        hit.addEventListener('pointerleave', function () {
          barNode.classList.remove('is-hover');
          tip.hide();
        });
        hit.addEventListener('pointermove', function (event) {
          tip.show(event, tooltipTitle, lines);
        });
        hit.addEventListener('pointerdown', function (event) {
          tip.show(event, tooltipTitle, lines);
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
    var hidden = container.__tlLineHidden;
    if (!hidden || typeof hidden !== 'object') hidden = { wake: false, sleep: false };
    container.__tlLineHidden = hidden;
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
        class: 'chart-line-svg',
        'aria-label': (data && data.ariaLabel) || '作息折线图'
      });
      frame.appendChild(svg);
      frame.style.minWidth = width + 'px';

      var legendState = {};
      function makeLegendButton(key, dotClass, text) {
        var button = UI.el('button', {
          class: 'line-legend-item',
          type: 'button',
          attrs: { 'aria-pressed': 'true', title: '点击隐藏或显示' + text + '折线' }
        }, [
          UI.el('span', { class: 'line-dot ' + dotClass }),
          UI.el('span', { text: text })
        ]);
        button.addEventListener('click', function () {
          hidden[key] = !hidden[key];
          tip.hide();
          renderChart();
        });
        legendState[key] = button;
        return button;
      }
      var legend = UI.el('div', { class: 'line-legend' }, [
        makeLegendButton('wake', 'line-dot-wake', '起床'),
        makeLegendButton('sleep', 'line-dot-sleep', '入睡')
      ]);
      frame.insertBefore(legend, svg);

      var count = Math.max(1, items.length);
      var colW = plotW / count;
      var showEvery = count <= 12 ? 1 : count <= 16 ? 2 : 5;
      var layer = svgEl('g', { class: 'chart-line-layer' });
      svg.appendChild(layer);

      function hasValue(value) {
        return value !== null && value !== undefined && Number.isFinite(Number(value));
      }

      function axisTimeLabel(value) {
        var minutes = Math.round(Number(value) || 0);
        var hours = Math.floor(minutes / 60);
        var mins = minutes % 60;
        return hours + ':' + (mins < 10 ? '0' + mins : String(mins));
      }

      function computeAxis() {
        var visibleKeys = [];
        if (!hidden.wake) visibleKeys.push('wake');
        if (!hidden.sleep) visibleKeys.push('sleep');
        if (visibleKeys.length !== 1) return { min: 0, max: 1440 };
        var key = visibleKeys[0];
        var min = Infinity;
        var max = -Infinity;
        items.forEach(function (item) {
          if (!hasValue(item[key])) return;
          var value = Number(item[key]);
          if (value < min) min = value;
          if (value > max) max = value;
        });
        if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1440 };
        var start = Math.max(0, Math.floor((min - 60) / 60) * 60);
        var end = Math.min(1440, Math.ceil((max + 60) / 60) * 60);
        if (end - start < 60) {
          if (start === 0) end = Math.min(1440, 60);
          else if (end === 1440) start = Math.max(0, 1380);
          else {
            start = Math.max(0, start - 30);
            end = Math.min(1440, end + 30);
          }
        }
        if (end <= start) return { min: 0, max: 1440 };
        return { min: start, max: end };
      }

      function axisTicks(min, max) {
        var span = max - min;
        var steps = [15, 30, 60, 120, 180, 240, 360];
        var step = steps[steps.length - 1];
        for (var i = 0; i < steps.length; i += 1) {
          if (span / steps[i] <= 5) {
            step = steps[i];
            break;
          }
        }
        var ticks = [];
        for (var value = min; value <= max + 0.001; value += step) {
          ticks.push(Math.round(value));
        }
        if (!ticks.length || ticks[ticks.length - 1] < max) ticks.push(max);
        return ticks;
      }

      function seriesLines(item) {
        var lines = [];
        if (!hidden.wake) {
          lines.push({
            label: '起床',
            value: hasValue(item.wake) ? U.formatTime(item.wake) : '—',
            color: 'var(--chart-wake)'
          });
        }
        if (!hidden.sleep) {
          lines.push({
            label: '入睡',
            value: hasValue(item.sleep) ? U.formatTime(item.sleep) : '—',
            color: 'var(--chart-sleep)'
          });
        }
        if (!lines.length) lines.push({ label: '状态', value: '已隐藏全部折线' });
        return lines;
      }

      function renderChart() {
        UI.clear(layer);
        var axis = computeAxis();
        var yFor = function (value) {
          return top + plotH - ((Number(value) - axis.min) / (axis.max - axis.min)) * plotH;
        };
        axisTicks(axis.min, axis.max).forEach(function (value) {
          var y = yFor(value);
          layer.appendChild(svgEl('line', { x1: left, y1: y, x2: left + plotW, y2: y, class: 'chart-grid-line' }));
          layer.appendChild(svgEl('text', {
            x: left - 8,
            y: y + 4,
            'text-anchor': 'end',
            class: 'chart-axis-text'
          }, axisTimeLabel(value)));
        });

        var hasVisiblePoint = false;
        function drawSeries(key, className) {
          var segment = [];
          function flush() {
            if (segment.length > 1) {
              var d = segment.map(function (point, index) {
                return (index === 0 ? 'M' : 'L') + point.x + ' ' + point.y;
              }).join(' ');
              layer.appendChild(svgEl('path', { d: d, class: 'line-path ' + className }));
            }
            if (segment.length === 1) {
              layer.appendChild(svgEl('circle', {
                cx: segment[0].x,
                cy: segment[0].y,
                r: 3,
                class: 'line-point ' + className
              }));
            }
            segment = [];
          }
          items.forEach(function (item, index) {
            if (!hasValue(item[key])) {
              flush();
              return;
            }
            var x = left + colW * (index + 0.5);
            segment.push({ x: x, y: yFor(item[key]) });
            hasVisiblePoint = true;
          });
          flush();
        }

        if (!hidden.wake) drawSeries('wake', 'line-wake');
        if (!hidden.sleep) drawSeries('sleep', 'line-sleep');

        var allHidden = !!(hidden.wake && hidden.sleep);
        var hasAnyData = false;
        items.forEach(function (item) {
          if (hasValue(item.wake) || hasValue(item.sleep)) hasAnyData = true;
        });

        if (allHidden) {
          layer.appendChild(svgEl('text', {
            x: left + plotW / 2,
            y: top + plotH / 2,
            'text-anchor': 'middle',
            class: 'chart-empty-svg'
          }, hasAnyData ? '已隐藏全部折线' : ((data && data.emptyText) || '该范围暂无有效作息记录')));
        } else if (!hasVisiblePoint) {
          layer.appendChild(svgEl('text', {
            x: left + plotW / 2,
            y: top + plotH / 2,
            'text-anchor': 'middle',
            class: 'chart-empty-svg'
          }, (data && data.emptyText) || '该范围暂无有效作息记录'));
        }

        ['wake', 'sleep'].forEach(function (key) {
          var button = legendState[key];
          if (!button) return;
          var isHidden = !!hidden[key];
          button.classList.toggle('is-off', isHidden);
          button.setAttribute('aria-pressed', isHidden ? 'false' : 'true');
        });
      }

      renderChart();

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
        hit.addEventListener('pointerenter', function (event) { tip.show(event, tooltipTitle, seriesLines(item)); });
        hit.addEventListener('pointermove', function (event) {
          tip.show(event, tooltipTitle, seriesLines(item));
        });
        hit.addEventListener('pointerleave', function () { tip.hide(); });
        hit.addEventListener('pointerdown', function (event) { tip.show(event, tooltipTitle, seriesLines(item)); });

        if (index % showEvery === 0 || index === count - 1) {
          svg.appendChild(svgEl('text', {
            x: x,
            y: height - 12,
            'text-anchor': 'middle',
            class: 'chart-axis-text chart-x-label'
          }, item.label || ''));
        }
      });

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