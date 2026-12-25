(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  TL.views = TL.views || {};
  var UI = TL.ui;

  function analysisView(rootEl) {
    var app = TL.app;
    var saved = app.getAnalysisState();
    var tab = saved && saved.tab === 'review' ? 'review' : 'today';
    var subView = null;

    var view = UI.el('section', { class: 'analysis-view' });
    var tabsEl = UI.el('div', { class: 'analysis-tabs', attrs: { role: 'tablist', 'aria-label': '分析页面' } });
    var contentEl = UI.el('div', { class: 'analysis-content' });
    view.appendChild(tabsEl);
    view.appendChild(contentEl);

    function renderTabs() {
      UI.clear(tabsEl);
      [
        { value: 'today', label: '今日' },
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
        subView = TL.views.review.mount(contentEl);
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

    function forward(name) {
      return function (value) {
        if (subView && typeof subView[name] === 'function') subView[name](value);
      };
    }

    return {
      destroy: destroySub,
      onTimerTick: forward('onTimerTick'),
      onThemeChange: forward('onThemeChange'),
      onSettingsChange: forward('onSettingsChange'),
      onDateChange: forward('onDateChange'),
      onResize: forward('onResize')
    };
  }

  TL.views.analysis = { mount: analysisView };
})(typeof window !== 'undefined' ? window : globalThis);
