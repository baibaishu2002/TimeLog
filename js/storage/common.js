(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TL = root.TL || {};
    root.TL.storage = root.TL.storage || {};
    root.TL.storage.common = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function splitPath(relPath) {
    var parts = String(relPath || '')
      .split('/')
      .filter(function (part) { return part.length > 0; });
    for (var i = 0; i < parts.length; i += 1) {
      if (parts[i] === '.' || parts[i] === '..') throw new Error('非法文件路径');
    }
    return parts;
  }

  function datePath(dateIso) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateIso || ''));
    if (!match) throw new Error('非法日期');
    return match[1] + '/' + match[2] + '/' + dateIso + '.md';
  }

  return {
    splitPath: splitPath,
    datePath: datePath
  };
});
