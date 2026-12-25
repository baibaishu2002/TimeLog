(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./util.js'));
  } else {
    root.TL = root.TL || {};
    root.TL.markdown = factory(root.TL.util);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U) {
  'use strict';

  var DIARY_HEADING = /^##\s*(?:✍️\s*)?日记\s*$/u;
  var TIME_HEADING = /^##\s*(?:⏰\s*)?时间日志\s*$/u;
  var WAKE_LINE = /^[-*]\s*起床\s+(\d{1,2}:\d{2})\s*$/;
  var SLEEP_LINE = /^[-*]\s*入睡\s+(\d{1,2}:\d{2})\s*$/;
  var ENTRY_LINE = /^[-*]\s*【(.+)】\s*(\d{1,2}:\d{2})\s*[~～]\s*(\d{1,2}:\d{2})\s*(.*)$/;
  var TRAILING_DURATION = /[（(]\s*(?:\d+\s*h\s*\d+\s*min|\d+\s*min)\s*[）)]\s*$/i;
  var UID_LINE = /^\s*uid\s*:\s*"?(\d{14})"?\s*$/m;
  var UID_KEY = /^\s*uid\s*:\s*(.*)$/m;

  function splitFrontMatter(text) {
    var lines = text.split('\n');
    var result = { uid: null, uidMissing: true, lines: lines, warnings: [] };
    if (lines.length && lines[0].trim() === '---') {
      var end = -1;
      for (var i = 1; i < lines.length; i += 1) {
        if (lines[i].trim() === '---') {
          end = i;
          break;
        }
      }
      if (end > 0) {
        var front = lines.slice(1, end).join('\n');
        var match = UID_LINE.exec(front);
        if (match) {
          result.uid = match[1];
          result.uidMissing = false;
        } else if (UID_KEY.test(front)) {
          result.warnings.push('文件头的 UID 格式不合法，将按本次时间重新生成');
        }
        var frontLines = lines.slice(1, end);
        for (var f = 0; f < frontLines.length; f += 1) {
          var frontLine = frontLines[f].trim();
          if (!frontLine || /^uid\s*:/.test(frontLine)) continue;
          result.warnings.push('文件头包含无法识别的内容：' + frontLine.slice(0, 60));
        }
        result.lines = lines.slice(end + 1);
      } else {
        result.warnings.push('文件头缺少结束分隔线，已将全文按正文处理');
      }
    }
    return result;
  }

  function findHeading(lines, regex, start) {
    for (var i = Math.max(0, start || 0); i < lines.length; i += 1) {
      if (regex.test(lines[i].trim())) return i;
    }
    return -1;
  }

  function stripDurationSuffix(description) {
    var value = String(description || '').trim();
    return value.replace(TRAILING_DURATION, '').trim();
  }

  function parseTimeValue(raw, warnings, context) {
    var normalized = U.normalizeTime(raw);
    if (!normalized) {
      warnings.push(context + '的时间格式不合法：' + raw);
      return null;
    }
    if (normalized !== raw) {
      warnings.push(context + '的时间已按 5 分钟规则归一化为 ' + normalized);
    }
    return normalized;
  }

  function checkTail(lines, start, warnings) {
    if (start < 0) return;
    var inMermaid = false;
    for (var i = start; i < lines.length; i += 1) {
      var line = lines[i].trim();
      if (!line) continue;
      if (inMermaid) {
        if (line.indexOf('```') === 0) inMermaid = false;
        continue;
      }
      if (/^```\s*mermaid/i.test(line)) {
        inMermaid = true;
        continue;
      }
      if (line.indexOf('```') === 0) {
        warnings.push('时间日志之后存在无法识别的内容：' + line.slice(0, 80));
        return;
      }
      if (line === '---' || line.indexOf('>[!summary]') === 0 || line.indexOf('>-') === 0) {
        continue;
      }
      warnings.push('时间日志之后存在无法识别的内容：' + line.slice(0, 80));
      return;
    }
    if (inMermaid) warnings.push('Mermaid 代码块缺少结束标记');
  }

  function parse(text) {
    var normalizedText = U.normalizeText(text);
    var front = splitFrontMatter(normalizedText);
    var lines = front.lines;
    var warnings = front.warnings.slice();
    var diary = '';
    var wake = null;
    var sleep = null;
    var entries = [];

    var diaryIndex = findHeading(lines, DIARY_HEADING, 0);
    var timeIndex = findHeading(lines, TIME_HEADING, 0);

    if (diaryIndex === -1) {
      warnings.push('缺少「## ✍️ 日记」标题');
    } else if (diaryIndex > 0) {
      var beforeDiary = lines.slice(0, diaryIndex).filter(function (line) { return line.trim() !== ''; });
      if (beforeDiary.length) warnings.push('日记标题前存在无法识别的内容');
    }
    if (timeIndex === -1) {
      warnings.push('缺少「## ⏰ 时间日志」标题');
    } else if (diaryIndex !== -1 && timeIndex < diaryIndex) {
      warnings.push('「时间日志」标题位于「日记」标题之前');
    }

    if (diaryIndex !== -1) {
      var diaryEnd = timeIndex !== -1 && timeIndex > diaryIndex ? timeIndex : lines.length;
      var diaryLines = lines.slice(diaryIndex + 1, diaryEnd);
      diary = diaryLines.join('\n').replace(/^\n+|\n+$/g, '');
    } else if (timeIndex === -1) {
      diary = lines.join('\n').replace(/^\n+|\n+$/g, '');
    }

    if (timeIndex !== -1) {
      var tailStart = -1;
      for (var i = timeIndex + 1; i < lines.length; i += 1) {
        var rawLine = lines[i];
        var line = rawLine.trim();
        if (!line) continue;
        if (line === '---' || line.indexOf('>[!summary]') === 0 || line.indexOf('```') === 0) {
          tailStart = i;
          break;
        }
        if (/^#{1,6}\s/.test(line)) {
          tailStart = i;
          break;
        }

        var wakeMatch = WAKE_LINE.exec(line);
        if (wakeMatch) {
          wake = parseTimeValue(wakeMatch[1], warnings, '起床');
          continue;
        }
        var sleepMatch = SLEEP_LINE.exec(line);
        if (sleepMatch) {
          sleep = parseTimeValue(sleepMatch[1], warnings, '入睡');
          continue;
        }
        var entryMatch = ENTRY_LINE.exec(line);
        if (entryMatch) {
          var category = U.trimOrEmpty(entryMatch[1]);
          var start = parseTimeValue(entryMatch[2], warnings, '条目开始');
          var end = parseTimeValue(entryMatch[3], warnings, '条目结束');
          var description = stripDurationSuffix(entryMatch[4]);
          if (!category) {
            warnings.push('时间日志中存在分类为空的条目');
            continue;
          }
          if (!start || !end) continue;
          if (U.timeToMinutes(end) < U.timeToMinutes(start)) {
            warnings.push('条目「' + category + '」结束时间早于开始时间');
          }
          entries.push({
            id: U.uuid(),
            category: category,
            start: start,
            end: end,
            description: description
          });
          continue;
        }
        warnings.push('时间日志中无法识别的行：' + line.slice(0, 80));
      }
      checkTail(lines, tailStart, warnings);
    }

    if (wake === null && sleep === null && entries.length === 0 && timeIndex !== -1) {
      // 有时间日志标题但没有可识别内容：可能是仅日记文件，也可能是格式错误。
      var timeContent = lines
        .slice(timeIndex + 1)
        .join('\n')
        .split('\n---\n')[0]
        .trim();
      if (timeContent) warnings.push('时间日志标题下没有可识别的时间记录');
    }

    return {
      uid: front.uid,
      uidMissing: front.uidMissing,
      diary: diary,
      wake: wake,
      sleep: sleep,
      entries: entries,
      warnings: warnings,
      hasTimeData: !!(wake || sleep || entries.length),
      raw: normalizedText
    };
  }

  function entryMinutes(entry) {
    var minutes = U.minutesBetween(entry.start, entry.end);
    if (minutes === null) return 0;
    return Math.max(0, minutes);
  }

  function groupEntries(entries) {
    var groups = [];
    var map = new Map();
    for (var i = 0; i < entries.length; i += 1) {
      var entry = entries[i];
      var category = U.trimOrEmpty(entry.category);
      if (!category) continue;
      if (!map.has(category)) {
        var group = { category: category, minutes: 0 };
        map.set(category, group);
        groups.push(group);
      }
      map.get(category).minutes += entryMinutes(entry);
    }
    return groups;
  }

  function normalizeEntryForFile(entry) {
    var category = U.trimOrEmpty(entry.category).replace(/[\r\n]+/g, ' ');
    var start = U.normalizeTime(entry.start);
    var end = U.normalizeTime(entry.end);
    var description = String(entry.description === null || entry.description === undefined ? '' : entry.description)
      .replace(/[\r\n]+/g, ' ')
      .trim();
    if (!category || !start || !end) return null;
    return {
      id: entry.id || U.uuid(),
      category: category,
      start: start,
      end: end,
      description: description
    };
  }

  function normalizeEntries(entries) {
    var result = [];
    for (var i = 0; i < (entries || []).length; i += 1) {
      var item = normalizeEntryForFile(entries[i]);
      if (item) result.push(item);
    }
    result.sort(function (a, b) {
      var aStart = U.timeToMinutes(a.start);
      var bStart = U.timeToMinutes(b.start);
      if (aStart !== bStart) return aStart - bStart;
      var aEnd = U.timeToMinutes(a.end);
      var bEnd = U.timeToMinutes(b.end);
      return aEnd - bEnd;
    });
    return result;
  }

  function serialize(record, options) {
    var opts = options || {};
    var diary = U.normalizeText(record && record.diary ? record.diary : '').replace(/\s+$/g, '');
    var wake = U.normalizeTime(record && record.wake ? record.wake : '');
    var sleep = U.normalizeTime(record && record.sleep ? record.sleep : '');
    var entries = normalizeEntries(record && record.entries ? record.entries : []);
    var uid = opts.uid || (record && record.uid) || U.formatUid(new Date());
    if (!/^\d{14}$/.test(uid)) uid = U.formatUid(new Date());

    var files = [];
    files.push('---');
    files.push('uid: "' + uid + '"');
    files.push('---');
    files.push('');
    files.push('## ✍️ 日记');
    files.push('');
    if (diary) {
      files.push(diary);
      files.push('');
    }
    files.push('## ⏰ 时间日志');
    files.push('');

    var hasTimeData = !!(wake || sleep || entries.length);
    if (wake) files.push('- 起床 ' + wake);
    for (var i = 0; i < entries.length; i += 1) {
      var entry = entries[i];
      var line =
        '- 【' +
        entry.category +
        '】' +
        entry.start +
        '~' +
        entry.end +
        (entry.description ? ' ' + entry.description : '') +
        '（' +
        U.formatDuration(entryMinutes(entry)) +
        '）';
      files.push(line);
    }
    if (sleep) files.push('- 入睡 ' + sleep);

    if (hasTimeData) {
      var span = wake && sleep ? U.minutesBetween(wake, sleep) : null;
      if (span !== null && span < 0) span = null;
      var recorded = 0;
      for (var j = 0; j < entries.length; j += 1) recorded += entryMinutes(entries[j]);
      var unrecorded = span === null ? null : Math.max(0, span - recorded);
      var groups = groupEntries(entries);

      files.push('');
      files.push('---');
      files.push('>[!summary]+ 时长统计');
      for (var k = 0; k < groups.length; k += 1) {
        files.push('>- ' + groups[k].category + ': ' + U.formatDuration(groups[k].minutes));
      }
      if (unrecorded !== null) {
        files.push('>- 未记录: ' + U.formatDuration(unrecorded));
      }

      if (groups.length) {
        files.push('');
        files.push('```mermaid');
        files.push('pie');
        files.push('    title 时间分布');
        for (var g = 0; g < groups.length; g += 1) {
          files.push('    "' + U.escapeMermaidName(groups[g].category) + '" : ' + groups[g].minutes);
        }
        files.push('```');
      }
    }

    return files.join('\n').replace(/\s+$/g, '') + '\n';
  }

  function recordFromParsed(parsed) {
    return {
      uid: parsed.uid,
      uidMissing: parsed.uidMissing,
      diary: parsed.diary,
      wake: parsed.wake,
      sleep: parsed.sleep,
      entries: parsed.entries.map(function (entry) {
        return {
          id: entry.id,
          category: entry.category,
          start: entry.start,
          end: entry.end,
          description: entry.description
        };
      }),
      warnings: parsed.warnings.slice(),
      hasTimeData: parsed.hasTimeData
    };
  }

  return {
    parse: parse,
    serialize: serialize,
    recordFromParsed: recordFromParsed,
    groupEntries: groupEntries,
    entryMinutes: entryMinutes,
    normalizeEntries: normalizeEntries,
    stripDurationSuffix: stripDurationSuffix
  };
});