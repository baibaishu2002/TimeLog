(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  var U = TL.util;

  var ICONS = {
    today:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/><path d="M8 14h2M14 14h2M8 17.5h2M14 17.5h2"/></svg>',
    review:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    settings:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.15.6.64 1.05 1.26 1.16H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15Z"/></svg>',
    clock:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></svg>',
    plus:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    trash:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6.5 7l.8 13h9.4l.8-13M10 11v5M14 11v5"/></svg>',
    up:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
    chevronLeft:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
    chevronRight:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
    save:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/></svg>',
    folder:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    alert:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5 2.8 19.5h18.4z"/><path d="M12 9v4.5M12 17h.01"/></svg>',
    close:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    check:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
    timer:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 9v4.5l2.8 1.7M9 2h6M12 2v3"/></svg>',
    play:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>',
    stop:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    sun:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 15.2A8.2 8.2 0 0 1 8.8 4 8.6 8.6 0 1 0 20 15.2Z"/></svg>',
    monitor:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    refresh:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.5 8a7 7 0 0 1 11-1.5L20 12M4 12l2.5 5.5A7 7 0 0 0 17.5 16"/></svg>',
    external:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>',
    leaf:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 4C12 4 6 8 6 15a5 5 0 0 0 5 5c7 0 9-7 9-16Z"/><path d="M4 21c2-5 5-8 10-11"/></svg>'
  };

  function icon(name, className) {
    var span = document.createElement('span');
    span.className = 'icon' + (className ? ' ' + className : '');
    span.innerHTML = ICONS[name] || '';
    return span;
  }

  function el(tag, options, children) {
    var node = document.createElement(tag);
    if (options) {
      Object.keys(options).forEach(function (key) {
        var value = options[key];
        if (value === undefined || value === null) return;
        if (key === 'class' || key === 'className') {
          node.className = value;
        } else if (key === 'text') {
          node.textContent = value;
        } else if (key === 'html') {
          node.innerHTML = value;
        } else if (key === 'dataset') {
          Object.keys(value).forEach(function (dataKey) {
            node.dataset[dataKey] = value[dataKey];
          });
        } else if (key === 'style' && typeof value === 'object') {
          Object.keys(value).forEach(function (styleKey) {
            node.style[styleKey] = value[styleKey];
          });
        } else if (key === 'attrs') {
          Object.keys(value).forEach(function (attrKey) {
            if (value[attrKey] === true) node.setAttribute(attrKey, '');
            else if (value[attrKey] !== false && value[attrKey] !== null && value[attrKey] !== undefined) {
              node.setAttribute(attrKey, value[attrKey]);
            }
          });
        } else if (key.slice(0, 2) === 'on' && typeof value === 'function') {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (key === 'list' || key === 'form' || key === 'labels') {
          node.setAttribute(key, value);
        } else if (key in node) {
          try {
            node[key] = value;
          } catch (error) {
            node.setAttribute(key, value);
          }
        } else {
          node.setAttribute(key, value);
        }
      });
    }
    appendChildren(node, children);
    return node;
  }

  function appendChildren(node, children) {
    if (children === undefined || children === null) return;
    if (Array.isArray(children)) {
      children.forEach(function (child) {
        if (child === undefined || child === null || child === false) return;
        if (typeof child === 'string' || typeof child === 'number') node.appendChild(document.createTextNode(String(child)));
        else node.appendChild(child);
      });
    } else if (typeof children === 'string' || typeof children === 'number') {
      node.appendChild(document.createTextNode(String(children)));
    } else {
      node.appendChild(children);
    }
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function showToast(message, options) {
    var opts = options || {};
    var rootEl = document.getElementById('toast-root');
    if (!rootEl) return;
    var toast = el('div', { class: 'toast toast-' + (opts.type || 'info'), role: 'status' }, [
      el('span', { class: 'toast-message', text: message })
    ]);
    if (opts.action && typeof opts.action.onClick === 'function') {
      var actionButton = el('button', {
        class: 'toast-action',
        type: 'button',
        text: opts.action.label || '查看',
        onclick: function () {
          remove();
          opts.action.onClick();
        }
      });
      toast.appendChild(actionButton);
    }
    rootEl.appendChild(toast);
    var timeout = setTimeout(remove, opts.duration || (opts.action ? 6000 : 3400));
    function remove() {
      clearTimeout(timeout);
      toast.classList.add('toast-out');
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 180);
    }
  }

  var activeModal = null;

  function showModal(options) {
    var opts = options || {};
    var dialog = document.getElementById('app-dialog');
    if (!dialog) return Promise.resolve(null);
    if (dialog.open) {
      dialog.close('replaced');
    }
    clear(dialog);
    dialog.className = 'app-dialog' + (opts.tone ? ' dialog-' + opts.tone : '');

    var settled = false;
    var resolvePromise;
    var promise = new Promise(function (resolve) { resolvePromise = resolve; });

    function finish(value) {
      if (settled) return;
      settled = true;
      activeModal = null;
      if (TL.app && typeof TL.app.onModalClosed === 'function') TL.app.onModalClosed();
      if (dialog.open) dialog.close();
      resolvePromise(value);
    }

    activeModal = { finish: finish, options: opts };
    if (TL.app && typeof TL.app.onModalOpened === 'function') TL.app.onModalOpened();

    var header = el('div', { class: 'dialog-header' }, [
      el('h2', { class: 'dialog-title', text: opts.title || '提示' })
    ]);
    if (opts.dismissible !== false) {
      header.appendChild(
        el('button', {
          class: 'icon-button dialog-close',
          type: 'button',
          'aria-label': '关闭',
          onclick: function () { finish(null); }
        }, icon('close'))
      );
    }

    var body = el('div', { class: 'dialog-body' });
    if (opts.message) {
      var messages = Array.isArray(opts.message) ? opts.message : [opts.message];
      messages.forEach(function (message) {
        body.appendChild(el('p', { class: 'dialog-message', text: message }));
      });
    }
    if (opts.details && opts.details.length) {
      var list = el('ul', { class: 'dialog-list' });
      opts.details.forEach(function (item) {
        list.appendChild(el('li', { text: item }));
      });
      body.appendChild(list);
    }
    if (opts.content) body.appendChild(opts.content);

    var actions = el('div', { class: 'dialog-actions' });
    var actionsList = opts.actions && opts.actions.length
      ? opts.actions
      : [{ label: '知道了', value: true, style: 'primary' }];
    actionsList.forEach(function (action) {
      var button = el('button', {
        class: 'button ' + (action.style === 'primary' ? 'button-primary' : action.style === 'danger' ? 'button-danger' : 'button-secondary'),
        type: 'button',
        text: action.label
      });
      button.addEventListener('click', async function () {
        if (button.disabled) return;
        if (typeof action.onClick === 'function') {
          button.disabled = true;
          try {
            var result = await action.onClick();
            if (result === false) {
              button.disabled = false;
              return;
            }
          } catch (error) {
            button.disabled = false;
            setDialogError(error && error.message ? error.message : '操作失败');
            return;
          }
        }
        finish(action.value === undefined ? action.label : action.value);
      });
      actions.appendChild(button);
    });

    dialog.appendChild(header);
    dialog.appendChild(body);
    dialog.appendChild(actions);

    var onCancel = function (event) {
      if (opts.dismissible === false) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      finish(null);
    };
    var onClose = function () {
      if (!settled) finish(null);
    };
    var onBackdrop = function (event) {
      if (event.target === dialog && opts.dismissible !== false) finish(null);
    };
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('close', onClose);
    dialog.addEventListener('click', onBackdrop);
    dialog.showModal();
    if (typeof opts.onOpen === 'function') opts.onOpen(dialog);
    var focusTarget = dialog.querySelector('.dialog-actions .button-primary, .dialog-actions .button') || dialog;
    if (focusTarget && focusTarget.focus) focusTarget.focus();
    return promise.finally(function () {
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('close', onClose);
      dialog.removeEventListener('click', onBackdrop);
    });
  }

  function isModalOpen() {
    var dialog = document.getElementById('app-dialog');
    return !!(dialog && dialog.open);
  }

  function closeModal() {
    if (activeModal) activeModal.finish(null);
    else {
      var dialog = document.getElementById('app-dialog');
      if (dialog && dialog.open) dialog.close();
    }
  }

  function confirmDialog(options) {
    var opts = options || {};
    return showModal({
      title: opts.title || '请确认',
      message: opts.message,
      tone: opts.tone,
      dismissible: true,
      actions: [
        { label: opts.cancelLabel || '取消', value: false, style: 'secondary' },
        {
          label: opts.confirmLabel || '确认',
          value: true,
          style: opts.danger ? 'danger' : 'primary'
        }
      ]
    }).then(function (value) { return value === true; });
  }

  function alertDialog(title, message, options) {
    return showModal({
      title: title,
      message: message,
      tone: options && options.tone,
      dismissible: true,
      actions: [{ label: options && options.okLabel ? options.okLabel : '知道了', value: true, style: 'primary' }]
    });
  }

  function showErrors(errors, title) {
    var details = (errors || []).map(function (error) {
      return error.message || String(error);
    });
    return showModal({
      title: title || '无法保存',
      message: '请修改以下内容后再保存：',
      details: details,
      tone: 'danger',
      dismissible: true,
      actions: [{ label: '返回修改', value: true, style: 'primary' }]
    });
  }

  function setDialogError(message) {
    var dialog = document.getElementById('app-dialog');
    if (!dialog || !dialog.open) {
      showToast(message, { type: 'error' });
      return;
    }
    var body = dialog.querySelector('.dialog-body');
    if (!body) {
      showToast(message, { type: 'error' });
      return;
    }
    var existing = body.querySelector('.dialog-error');
    if (existing) body.removeChild(existing);
    var error = el('p', { class: 'dialog-error', text: message });
    body.appendChild(error);
    if (error.scrollIntoView) error.scrollIntoView({ block: 'nearest' });
  }

  var themeMedia = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

  function effectiveTheme(setting) {
    if (setting === 'light' || setting === 'dark') return setting;
    return themeMedia && themeMedia.matches ? 'dark' : 'light';
  }

  function applyTheme(setting) {
    var effective = effectiveTheme(setting);
    document.documentElement.dataset.theme = effective;
    document.documentElement.style.colorScheme = effective;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', effective === 'dark' ? '#121714' : '#f6f7f4');
    return effective;
  }

  function onSystemThemeChange(callback) {
    if (!themeMedia) return function () {};
    var handler = function () { callback(themeMedia.matches ? 'dark' : 'light'); };
    if (themeMedia.addEventListener) themeMedia.addEventListener('change', handler);
    else if (themeMedia.addListener) themeMedia.addListener(handler);
    return function () {
      if (themeMedia.removeEventListener) themeMedia.removeEventListener('change', handler);
      else if (themeMedia.removeListener) themeMedia.removeListener(handler);
    };
  }

  function scrollToElement(node) {
    if (!node || !node.scrollIntoView) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(function () {
      if (node.focus && !node.disabled) node.focus({ preventScroll: true });
    }, 260);
  }

  function formatDuration(minutes) {
    return U.formatDuration(minutes);
  }

  function formatPercent(ratio) {
    return U.formatPercent(ratio);
  }

  TL.ui = {
    icon: icon,
    el: el,
    appendChildren: appendChildren,
    clear: clear,
    showToast: showToast,
    showModal: showModal,
    confirm: confirmDialog,
    alert: alertDialog,
    showErrors: showErrors,
    setDialogError: setDialogError,
    isModalOpen: isModalOpen,
    closeModal: closeModal,
    applyTheme: applyTheme,
    effectiveTheme: effectiveTheme,
    onSystemThemeChange: onSystemThemeChange,
    scrollToElement: scrollToElement,
    formatDuration: formatDuration,
    formatPercent: formatPercent
  };
})(typeof window !== 'undefined' ? window : globalThis);