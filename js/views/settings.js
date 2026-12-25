(function (root) {
  'use strict';

  var TL = root.TL = root.TL || {};
  TL.views = TL.views || {};
  var UI = TL.ui;
  var U = TL.util;
  var Store = TL.store;

  function settingsView(rootEl) {
    var app = TL.app;
    var settings = app.getSettings();
    var categoriesList = null;
    var storageStatusEl = null;
    var themeHintEl = null;

    var view = UI.el('section', { class: 'view settings-view' });

    function persist() {
      app.commitSettings();
    }

    function storageModeLabel(status) {
      if (status.backend === 'wta') return 'Android 文件夹（WebToApp）';
      if (status.backend === 'fsa') return '电脑文件夹';
      if (status.backend === 'opfs') return '应用内部存储（OPFS）';
      if (status.backend === 'idb') return '应用内部存储（IndexedDB）';
      if (status.backend === 'local') return '应用内部存储（localStorage）';
      return '未连接';
    }

    function permissionLabel(status) {
      if (!status.ready) {
        if (status.needsPermission) return '需要重新授权';
        if (status.needsPick) return '未选择文件夹';
        return '不可用';
      }
      return status.writable ? '可读写' : '只读';
    }

    function storageCard() {
      var status = app.getStorage();
      var card = UI.el('section', { class: 'card settings-card storage-card' });
      card.appendChild(
        UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon' }, UI.icon('folder')),
            UI.el('h2', { text: '数据存储' })
          ]),
          UI.el('span', { class: 'pill ' + (status.ready && status.writable ? 'pill-ok' : 'pill-warn'), text: permissionLabel(status) })
        ])
      );

      storageStatusEl = UI.el('div', { class: 'storage-status' });
      function row(label, value) {
        storageStatusEl.appendChild(
          UI.el('div', { class: 'storage-row' }, [
            UI.el('span', { class: 'storage-label', text: label }),
            UI.el('span', { class: 'storage-value', text: value })
          ])
        );
      }
      row('存储方式', storageModeLabel(status));
      if (status.bridgeAvailable) {
        row('目录桥接', '已检测到 WtaDirectory（Folder）');
      } else if (
        (status.backend === 'opfs' || status.backend === 'idb' || status.backend === 'local') &&
        (!status.directoryApiAvailable || status.isAndroid)
      ) {
        row('目录桥接', '未检测到 WtaDirectory（当前打包版本未提供 Folder）');
      }
      row('数据目录', status.dirName || '未选择');
      row('文件路径', 'YYYY/MM/YYYY-MM-DD.md');
      card.appendChild(storageStatusEl);

      if (status.warning) {
        card.appendChild(UI.el('p', { class: 'card-hint warning-text', text: status.warning }));
      }
      if (status.error) {
        card.appendChild(UI.el('p', { class: 'card-hint warning-text', text: status.error }));
      }

      var actions = UI.el('div', { class: 'settings-actions' });
      if (status.backend === 'fsa' || status.backend === 'wta') {
        var selectLabel = status.needsPermission ? '重新授权' : status.dirName ? '重新选择文件夹' : '选择数据文件夹';
        var selectButton = UI.el('button', {
          class: 'button button-primary',
          type: 'button',
          text: selectLabel
        });
        selectButton.addEventListener('click', function () {
          if (status.needsPermission) {
            authorizePermission();
          } else {
            app.pickDirectory();
          }
        });
        actions.appendChild(selectButton);
      } else if (!status.backend) {
        var checkButton = UI.el('button', { class: 'button button-primary', type: 'button', text: '检查存储' });
        checkButton.addEventListener('click', function () { app.showStorageDialog(); });
        actions.appendChild(checkButton);
      }
      if (actions.childNodes.length) card.appendChild(actions);

      var helpText;
      if (status.backend === 'wta') {
        helpText = '由 WebToApp 的 Folder 目录桥接提供。授权随已安装应用保留；重新导出的 APK 需要重新选择文件夹。';
      } else if (status.bridgeAvailable) {
        helpText = '检测到 WebToApp 目录桥接，但当前未使用 Android 文件夹。';
      } else if (status.backend === 'opfs') {
        helpText = status.warning
          ? ''
          : '当前版本没有用户可见文件夹能力，数据保存在应用内部 OPFS。清理应用数据或卸载会丢失；与电脑/Android 文件夹不互通。';
      } else if (status.backend === 'idb') {
        helpText = status.warning
          ? ''
          : '当前版本没有用户可见文件夹能力，数据保存在应用内部 IndexedDB。清理应用数据或卸载会丢失；与电脑/Android 文件夹不互通。';
      } else if (status.backend === 'local') {
        helpText = status.warning
          ? ''
          : '当前版本没有用户可见文件夹能力，数据保存在应用内部 localStorage。容量有限，清理应用数据或卸载会丢失。';
      } else {
        helpText = '未检测到目录授权能力。';
      }
      if (helpText) card.appendChild(UI.el('p', { class: 'card-hint', text: helpText }));

      if (!status.bridgeAvailable && status.backend === 'opfs') {
        card.appendChild(
          UI.el('p', {
            class: 'card-hint',
            text: '安卓打包提示：如果当前 WebToApp 版本提供 Folder / Native Bridge，启用后网页会自动切换为 Android 文件夹；没有该选项时只能使用应用内部存储。'
          })
        );
      } else if (!status.bridgeAvailable && (status.backend === 'idb' || status.backend === 'local')) {
        card.appendChild(
          UI.el('p', {
            class: 'card-hint',
            text: '当前打包版本没有 Folder 目录桥接，网页无法直接读写用户可见文件夹。如需文件夹模式，需要换用支持 SAF 目录授权桥接的 Android 打包方式。'
          })
        );
      }

      return card;
    }

    async function authorizePermission() {
      var result = await TL.storage.ensureReady({ interactive: true });
      if (!result.ok) {
        UI.showToast(result.message || '未获得文件夹读写权限', { type: 'error' });
        return;
      }
      app.refreshStorageStatus();
      app.refreshPendingBanners();
      app.refreshView();
      UI.showToast('数据文件夹授权已恢复', { type: 'success' });
    }

    function saveCard() {
      var card = UI.el('section', { class: 'card settings-card save-card' });
      card.appendChild(
        UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon' }, UI.icon('save')),
            UI.el('h2', { text: '保存行为' })
          ])
        ])
      );
      var input = UI.el('input', { type: 'checkbox', class: 'switch-input', checked: !!settings.writeBack });
      input.addEventListener('change', function () {
        settings.writeBack = !!input.checked;
        persist();
        UI.showToast(input.checked ? '已开启直接写回文件' : '已关闭直接写回文件', {
          type: input.checked ? 'success' : 'info'
        });
      });
      card.appendChild(
        UI.el('label', { class: 'switch-row' }, [
          UI.el('span', { class: 'switch-copy' }, [
            UI.el('strong', { text: '直接写回文件' }),
            UI.el('span', { text: '关闭后保存操作会被阻止，不代表启用自动保存。' })
          ]),
          UI.el('span', { class: 'switch' }, [input, UI.el('span', { class: 'switch-track' })])
        ])
      );
      card.appendChild(
        UI.el('p', {
          class: 'card-hint',
          text: '每日文件只在主动点击「保存」时写入；所有编辑会先保存在本机草稿中。'
        })
      );
      return card;
    }

    function themeCard() {
      var card = UI.el('section', { class: 'card settings-card theme-card' });
      card.appendChild(
        UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon' }, UI.icon('sun')),
            UI.el('h2', { text: '外观' })
          ])
        ])
      );
      var segmented = UI.el('div', { class: 'segmented theme-segmented', attrs: { 'aria-label': '主题' } });
      [
        { value: 'system', label: '跟随系统', icon: 'monitor' },
        { value: 'light', label: '浅色', icon: 'sun' },
        { value: 'dark', label: '深色', icon: 'moon' }
      ].forEach(function (item) {
        var button = UI.el('button', {
          class: 'segmented-button theme-button' + (settings.theme === item.value ? ' is-active' : ''),
          type: 'button',
          'aria-pressed': settings.theme === item.value ? 'true' : 'false'
        }, [UI.icon(item.icon), UI.el('span', { text: item.label })]);
        button.addEventListener('click', function () {
          app.setTheme(item.value);
        });
        segmented.appendChild(button);
      });
      card.appendChild(segmented);
      themeHintEl = UI.el('p', {
        class: 'card-hint',
        text: '当前实际显示：' + (app.getEffectiveTheme() === 'dark' ? '深色' : '浅色')
      });
      card.appendChild(themeHintEl);
      return card;
    }

    function renderCategories() {
      if (!categoriesList) return;
      UI.clear(categoriesList);
      settings.categories.forEach(function (category, index) {
        var row = UI.el('div', { class: 'category-edit-row', dataset: { categoryId: category.id } });
        var color = UI.el('input', {
          type: 'color',
          class: 'color-input',
          value: U.normalizeHexColor(category.color, '#8a958e'),
          'aria-label': '分类颜色'
        });
        color.addEventListener('input', function () {
          category.color = U.normalizeHexColor(color.value, category.color);
          persist();
        });

        var name = UI.el('input', {
          type: 'text',
          class: 'input category-name-input',
          value: category.name,
          'aria-label': '分类名称'
        });
        function commitName() {
          var next = U.trimOrEmpty(name.value);
          if (!next) {
            UI.showToast('分类名称不能为空', { type: 'error' });
            name.value = category.name;
            return;
          }
          var duplicate = settings.categories.some(function (other) {
            return other.id !== category.id && other.name === next;
          });
          if (duplicate) {
            UI.showToast('不能改名为已存在的分类', { type: 'error' });
            name.value = category.name;
            return;
          }
          if (next === category.name) {
            name.value = next;
            return;
          }
          category.name = next;
          persist();
          UI.showToast('分类已改名，仅影响本机设置', { type: 'info' });
        }
        name.addEventListener('change', commitName);
        name.addEventListener('blur', commitName);
        name.addEventListener('keydown', function (event) {
          if (event.key === 'Enter') name.blur();
        });

        var up = UI.el('button', {
          class: 'icon-button category-action',
          type: 'button',
          title: '上移',
          'aria-label': '上移分类'
        }, UI.icon('up'));
        up.disabled = index === 0;
        up.addEventListener('click', function () {
          if (index === 0) return;
          var swap = settings.categories[index - 1];
          settings.categories[index - 1] = category;
          settings.categories[index] = swap;
          persist();
          renderCategories();
        });

        var remove = UI.el('button', {
          class: 'icon-button category-action danger-icon',
          type: 'button',
          title: '删除',
          'aria-label': '删除分类'
        }, UI.icon('trash'));
        remove.addEventListener('click', async function () {
          if (settings.categories.length <= 1) {
            UI.showToast('至少保留一个分类', { type: 'error' });
            return;
          }
          var confirmed = await UI.confirm({
            title: '删除分类',
            message: '确定删除分类「' + category.name + '」吗？此操作只影响本机设置，历史文件仍使用旧分类名，新旧分类分开统计。',
            confirmLabel: '删除',
            danger: true
          });
          if (!confirmed) return;
          settings.categories = settings.categories.filter(function (item) { return item.id !== category.id; });
          persist();
          renderCategories();
          UI.showToast('已删除分类「' + category.name + '」', { type: 'info' });
        });

        row.appendChild(color);
        row.appendChild(name);
        row.appendChild(up);
        row.appendChild(remove);
        categoriesList.appendChild(row);
      });
    }

    function categoriesCard() {
      var card = UI.el('section', { class: 'card settings-card categories-card' });
      card.appendChild(
        UI.el('div', { class: 'card-heading' }, [
          UI.el('div', { class: 'card-title' }, [
            UI.el('span', { class: 'card-icon' }, UI.icon('today')),
            UI.el('h2', { text: '分类' })
          ]),
          UI.el('span', { class: 'card-subtitle', text: '至少保留一个' })
        ])
      );

      var addRow = UI.el('div', { class: 'category-add-row' });
      var addInput = UI.el('input', {
        type: 'text',
        class: 'input',
        placeholder: '新增分类名称',
        'aria-label': '新增分类名称'
      });
      var addButton = UI.el('button', { class: 'button button-secondary', type: 'button' }, [
        UI.icon('plus'),
        UI.el('span', { text: '添加' })
      ]);
      function addCategory() {
        var name = U.trimOrEmpty(addInput.value);
        if (!name) {
          UI.showToast('分类名称不能为空', { type: 'error' });
          return;
        }
        var existing = settings.categories.filter(function (category) { return category.name === name; })[0];
        if (existing) {
          UI.showToast('分类已存在，已定位到该分类', { type: 'info' });
          var row = categoriesList.querySelector('[data-category-id="' + existing.id + '"]');
          if (row) {
            var input = row.querySelector('.category-name-input');
            if (input) {
              input.focus();
              input.select();
            }
          }
          return;
        }
        settings.categories.push({
          id: U.uuid(),
          name: name,
          color: Store.nextCategoryColor(settings.categories)
        });
        persist();
        addInput.value = '';
        renderCategories();
        UI.showToast('已添加分类「' + name + '」', { type: 'success' });
        addInput.focus();
      }
      addButton.addEventListener('click', addCategory);
      addInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') addCategory();
      });
      addRow.appendChild(addInput);
      addRow.appendChild(addButton);
      card.appendChild(addRow);

      categoriesList = UI.el('div', { class: 'categories-list' });
      card.appendChild(categoriesList);
      renderCategories();
      card.appendChild(
        UI.el('p', {
          class: 'card-hint',
          text: '改名、删除、排序和颜色立即保存在本机。历史文件仍使用旧分类名；旧分类没有颜色设置时使用默认颜色。设置不在设备之间同步。'
        })
      );
      return card;
    }

    view.appendChild(storageCard());
    view.appendChild(saveCard());
    view.appendChild(themeCard());
    view.appendChild(categoriesCard());
    rootEl.appendChild(view);

    return {
      destroy: function () {},
      onThemeChange: function () {
        if (themeHintEl) themeHintEl.textContent = '当前实际显示：' + (app.getEffectiveTheme() === 'dark' ? '深色' : '浅色');
      },
      onSettingsChange: function () {
        if (themeHintEl) themeHintEl.textContent = '当前实际显示：' + (app.getEffectiveTheme() === 'dark' ? '深色' : '浅色');
      },
      onTimerTick: function () {},
      onDateChange: function () {},
      onResize: function () {}
    };
  }

  TL.views.settings = { mount: settingsView };
})(typeof window !== 'undefined' ? window : globalThis);