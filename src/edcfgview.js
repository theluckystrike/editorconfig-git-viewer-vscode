'use strict';
// Offline parser & hygiene auditor for .editorconfig, .gitattributes, .gitconfig and .gitmodules.
// Zero network calls, zero subprocesses, pure JavaScript.

function detectFormat(text, fileName = '') {
  const lower = String(fileName || '').toLowerCase();
  const src = String(text || '');
  if (lower.includes('editorconfig')) return 'EditorConfig';
  if (lower.includes('gitattributes')) return 'Git Attributes';
  if (lower.includes('gitmodules')) return 'Git Submodules';
  if (lower.includes('gitconfig')) return 'Git Config';
  if (/^\s*root\s*=\s*(true|false)/im.test(src) || /^\s*indent_style\s*=/im.test(src)) return 'EditorConfig';
  if (/^\s*\[submodule\s+"/im.test(src)) return 'Git Submodules';
  if (/^\s*\[(user|core|remote|http|credential|alias|branch)\b/im.test(src)) return 'Git Config';
  if (/\b(filter=lfs|text=auto|eol=lf|binary|linguist-)/m.test(src)) return 'Git Attributes';
  return 'EditorConfig';
}

function parseIniSections(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const preamble = [];
  const sections = [];
  let cur = null;

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) continue;

    const secMatch = trimmed.match(/^\[(.+)\]$/);
    if (secMatch) {
      cur = { header: secMatch[1].trim(), line: lineNo, props: {}, propLines: {}, rawLines: [raw] };
      sections.push(cur);
      continue;
    }

    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).replace(/\s+[#;].*$/, '').trim();
      if (cur) {
        cur.props[key] = val;
        cur.propLines[key] = lineNo;
        cur.rawLines.push(raw);
      } else {
        preamble.push({ key, value: val, line: lineNo, raw });
      }
    }
  }
  return { preamble, sections, totalLines: lines.length };
}

function parseRepoConfig(bufOrStr, fileName = '.editorconfig') {
  const text = Buffer.isBuffer(bufOrStr) ? bufOrStr.toString('utf8') : String(bufOrStr || '');
  const format = detectFormat(text, fileName);
  const lines = text.replace(/\r\n/g, '\n').split('\n');

  const rows = [];
  const matrixItems = [];
  const remoteItems = [];
  const hygieneItems = [];
  const findings = [];
  const meta = {
    format,
    fileName,
    rootDeclared: false,
    eolModes: new Set(),
    lfsPatterns: 0,
  };

  let rowIdx = 0;

  function addFinding(severity, category, rule, line, target, message, rowRef) {
    const f = { severity, category, rule, line, target, message };
    findings.push(f);
    if (rowRef) {
      rowRef.findings.push(f);
      if (severity === 'error') rowRef.errorCount += 1;
      else rowRef.warningCount += 1;
      rowRef.risk = rowRef.errorCount > 0 ? `${rowRef.errorCount} error(s)` : `${rowRef.warningCount} warning(s)`;
    }
    hygieneItems.push({ line, target, check: rule, status: severity, detail: message });
  }

  function addRow({ line, name, scope, kind, value, security, badge, raw, attrs }) {
    rowIdx += 1;
    const row = {
      index: rowIdx,
      line,
      name,
      scope,
      kind,
      value,
      security: security || 'OK',
      badge: badge || '',
      risk: 'Clean',
      errorCount: 0,
      warningCount: 0,
      raw: raw || '',
      findings: [],
      attrs: attrs || [],
    };
    rows.push(row);
    return row;
  }

  if (format === 'EditorConfig') {
    const { preamble, sections } = parseIniSections(text);
    const rootEntry = preamble.find((p) => p.key.toLowerCase() === 'root');
    meta.rootDeclared = !!(rootEntry && rootEntry.value.toLowerCase() === 'true');

    if (rootEntry) {
      const rRow = addRow({
        line: rootEntry.line,
        name: 'root',
        scope: 'preamble',
        kind: 'general',
        value: `root = ${rootEntry.value}`,
        security: meta.rootDeclared ? 'Stops parent traversal' : 'Continues upward',
        badge: 'ROOT',
        raw: rootEntry.raw,
        attrs: [{ key: 'root', value: rootEntry.value }],
      });
      if (!meta.rootDeclared) {
        addFinding('warning', 'EditorConfig', 'editorconfig-root-false', rootEntry.line, 'root', 'root = false allows parent directories outside the repo to override formatting rules.', rRow);
      } else {
        hygieneItems.push({ line: rootEntry.line, target: 'root', check: 'editorconfig-root-true', status: 'ok', detail: 'root = true stops upward directory traversal.' });
      }
    } else {
      const dummy = addRow({
        line: 1,
        name: '(missing root)',
        scope: 'preamble',
        kind: 'hygiene',
        value: 'root = true not declared',
        security: 'Inherits parent configs',
        badge: 'WARN',
        raw: '',
        attrs: [{ key: 'root', value: 'missing' }],
      });
      addFinding('warning', 'EditorConfig', 'editorconfig-missing-root', 1, 'root', 'No "root = true" preamble found. Parent directories may leak inconsistent editor settings into this repo.', dummy);
    }

    const seenGlobs = new Set();
    for (const sec of sections) {
      const p = {};
      for (const [k, v] of Object.entries(sec.props)) p[k.toLowerCase()] = v;
      const indent = p.indent_style ? `${p.indent_style}${p.indent_size ? `(${p.indent_size})` : ''}` : 'inherit';
      const eol = p.end_of_line || 'inherit';
      const charset = p.charset || 'inherit';
      const trim = p.trim_trailing_whitespace || 'inherit';
      const newline = p.insert_final_newline || 'inherit';
      if (p.end_of_line) meta.eolModes.add(p.end_of_line.toLowerCase());

      const row = addRow({
        line: sec.line,
        name: `[${sec.header}]`,
        scope: 'editorconfig:glob',
        kind: 'glob',
        value: `indent=${indent}, eol=${eol}, charset=${charset}`,
        security: `trim=${trim}, final_nl=${newline}`,
        badge: 'GLOB',
        raw: sec.rawLines.join('\n'),
        attrs: Object.entries(sec.props).map(([key, value]) => ({ key, value })),
      });

      matrixItems.push({
        line: sec.line,
        pattern: sec.header,
        kind: 'EditorConfig Glob',
        ruleA: indent,
        ruleB: `eol=${eol}, charset=${charset}`,
        detail: `trim=${trim}, final_nl=${newline}${p.max_line_length ? `, max=${p.max_line_length}` : ''}`,
      });

      if (seenGlobs.has(sec.header)) {
        addFinding('warning', 'Precedence', 'editorconfig-duplicate-glob', sec.line, sec.header, `Duplicate glob section "[${sec.header}]" overrides earlier definitions.`, row);
      }
      seenGlobs.add(sec.header);

      if (/makefile/i.test(sec.header) && p.indent_style && p.indent_style.toLowerCase() === 'space') {
        addFinding('error', 'Build Safety', 'editorconfig-makefile-spaces', sec.propLines.indent_style || sec.line, sec.header, 'Makefile recipes require literal tab indentation; indent_style = space breaks Make.', row);
      }
      if (p.end_of_line && p.end_of_line.toLowerCase() === 'cr') {
        addFinding('warning', 'Line Endings', 'editorconfig-legacy-cr-eol', sec.propLines.end_of_line || sec.line, sec.header, 'Legacy Mac CR line endings break modern POSIX and Git tooling. Prefer lf.', row);
      }
      if (p.indent_style && !['tab', 'space', 'unset'].includes(p.indent_style.toLowerCase())) {
        addFinding('error', 'Syntax', 'editorconfig-invalid-indent-style', sec.propLines.indent_style || sec.line, sec.header, `Invalid indent_style "${p.indent_style}". Expected "space" or "tab".`, row);
      }
      if (p.charset && /utf-8-bom/i.test(p.charset) && !/\.(bat|cmd|ps1|sln|csproj)/i.test(sec.header)) {
        addFinding('warning', 'Encoding', 'editorconfig-utf8-bom', sec.propLines.charset || sec.line, sec.header, 'utf-8-bom can break shell scripts, JSON parsers and Unix tools. Prefer utf-8.', row);
      }
    }

    if (meta.eolModes.has('lf') && meta.eolModes.has('crlf') && sections.length > 0) {
      hygieneItems.push({ line: 1, target: fileName, check: 'editorconfig-mixed-eol', status: 'ok', detail: 'File intentionally scopes both lf and crlf by glob pattern.' });
    }
  } else if (format === 'Git Attributes') {
    for (let i = 0; i < lines.length; i += 1) {
      const lineNo = i + 1;
      const raw = lines[i];
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const parts = trimmed.split(/\s+/);
      const pattern = parts[0];
      const attrs = parts.slice(1);
      const attrStr = attrs.join(' ');
      const isLfs = attrs.includes('filter=lfs');
      const isBinary = attrs.includes('binary') || attrs.includes('-text');
      const eolAttr = attrs.find((a) => a.startsWith('eol='));
      if (eolAttr) meta.eolModes.add(eolAttr.slice(4));
      if (isLfs) meta.lfsPatterns += 1;

      const row = addRow({
        line: lineNo,
        name: pattern,
        scope: 'gitattributes',
        kind: isLfs ? 'lfs' : 'glob',
        value: attrStr || '(no attributes)',
        security: isLfs ? 'Git LFS tracked' : (isBinary ? 'Binary' : 'Text / Git rule'),
        badge: isLfs ? 'LFS' : (isBinary ? 'BIN' : 'ATTR'),
        raw,
        attrs: attrs.map((a) => {
          const [k, v] = a.split('=');
          return { key: k, value: v === undefined ? 'set' : v };
        }),
      });

      matrixItems.push({
        line: lineNo,
        pattern,
        kind: isLfs ? 'Git LFS' : 'Git Attribute',
        ruleA: isBinary ? 'binary' : (attrs.find((a) => a.startsWith('text')) || 'default'),
        ruleB: eolAttr || (attrs.find((a) => a.startsWith('merge=')) || '-'),
        detail: attrStr,
      });

      if (isLfs) {
        remoteItems.push({ line: lineNo, name: pattern, kind: 'Git LFS Glob', target: 'filter=lfs diff=lfs merge=lfs', detail: attrStr });
        if (!attrs.includes('-text')) {
          addFinding('warning', 'Git LFS', 'gitattr-lfs-missing-notext', lineNo, pattern, 'Git LFS rule should include "-text" to prevent line-ending corruption of pointer/binary files.', row);
        }
      }
      if (/\.(png|jpg|jpeg|zip|pdf|mp4|bin|exe|dll|so)$/i.test(pattern) && attrs.includes('text') && !isBinary) {
        addFinding('error', 'Corruption Risk', 'gitattr-binary-marked-text', lineNo, pattern, `Binary extension "${pattern}" is marked as text, which will corrupt files on checkout.`, row);
      }
      if (attrs.includes('text') && attrs.includes('-text')) {
        addFinding('error', 'Conflict', 'gitattr-conflicting-text', lineNo, pattern, `Pattern "${pattern}" sets both "text" and "-text" on the same line.`, row);
      }
    }
  } else {
    // Git Config or Git Submodules
    const { sections } = parseIniSections(text);
    for (const sec of sections) {
      const m = sec.header.match(/^([A-Za-z0-9_-]+)(?:\s+"([^"]*)")?$/);
      const secType = m ? m[1].toLowerCase() : sec.header.toLowerCase();
      const secSub = m && m[2] ? m[2] : '';
      const label = secSub ? `${secType}:${secSub}` : secType;
      const p = {};
      for (const [k, v] of Object.entries(sec.props)) p[k.toLowerCase()] = v;

      const kind = secType === 'remote' || secType === 'submodule' ? 'remote'
        : (secType === 'alias' ? 'alias' : (secType === 'http' || secType === 'credential' ? 'hygiene' : 'general'));

      const summaryVal = Object.entries(sec.props).slice(0, 3).map(([k, v]) => `${k}=${v}`).join(', ');
      const row = addRow({
        line: sec.line,
        name: label,
        scope: format === 'Git Submodules' ? 'gitmodules' : 'gitconfig',
        kind,
        value: summaryVal || 'empty section',
        security: secType === 'http' || secType === 'credential' ? 'Security-sensitive' : secType.toUpperCase(),
        badge: secType.toUpperCase(),
        raw: sec.rawLines.join('\n'),
        attrs: Object.entries(sec.props).map(([key, value]) => ({ key, value })),
      });

      if (secType === 'remote' || secType === 'submodule') {
        const url = p.url || '';
        remoteItems.push({ line: sec.line, name: secSub || secType, kind: secType === 'submodule' ? 'Git Submodule' : 'Git Remote', target: url || '(missing url)', detail: p.path ? `path=${p.path}${p.branch ? `, branch=${p.branch}` : ''}` : (p.fetch || '') });
        if (/^http:\/\//i.test(url)) {
          addFinding('error', 'Transport Security', 'git-plaintext-http-url', sec.propLines.url || sec.line, label, `Plaintext http:// URL "${url}" is vulnerable to MITM tampering. Use https:// or ssh.`, row);
        }
        if (/https?:\/\/[^/\s@]+:[^/\s@]+@/i.test(url)) {
          addFinding('error', 'Secrets', 'git-embedded-url-credentials', sec.propLines.url || sec.line, label, 'Remote or submodule URL contains embedded username:password credentials.', row);
        }
        if (secType === 'submodule' && !p.branch && !p.shallow) {
          hygieneItems.push({ line: sec.line, target: label, check: 'submodule-pinned-commit', status: 'ok', detail: 'Submodule tracks pinned commit SHA in gitlink.' });
        }
      }

      if (secType === 'alias') {
        for (const [ak, av] of Object.entries(sec.props)) {
          remoteItems.push({ line: sec.propLines[ak] || sec.line, name: ak, kind: 'Git Alias', target: av, detail: av.startsWith('!') ? 'Shell command alias' : 'Git subcommand alias' });
          if (av.startsWith('!') && /(rm\s+-rf|curl\s+.*\|\s*(sh|bash)|push\s+--force\b)/i.test(av)) {
            addFinding('warning', 'Alias Safety', 'git-destructive-shell-alias', sec.propLines[ak] || sec.line, `alias.${ak}`, `Shell alias "${ak}" runs a potentially destructive or piped shell command.`, row);
          }
        }
      }

      if (secType === 'http' && p.sslverify && p.sslverify.toLowerCase() === 'false') {
        addFinding('error', 'TLS', 'git-sslverify-disabled', sec.propLines.sslVerify || sec.propLines.sslverify || sec.line, label, 'http.sslVerify = false disables TLS certificate verification for Git fetches and pushes.', row);
      }

      if (secType === 'credential' && p.helper && /\bstore\b/i.test(p.helper)) {
        addFinding('warning', 'Credentials', 'git-plaintext-credential-store', sec.propLines.helper || sec.line, label, 'credential.helper = store saves Git tokens in plaintext on disk (~/.git-credentials). Prefer osxkeychain, manager, or libsecret.', row);
      }

      if (secType === 'core' && p.autocrlf) {
        matrixItems.push({ line: sec.propLines.autocrlf || sec.line, pattern: 'core.autocrlf', kind: 'Git Core', ruleA: p.autocrlf, ruleB: p.eol || '-', detail: `filemode=${p.filemode || 'default'}` });
      }
    }
  }

  const findingErrors = findings.filter((f) => f.severity === 'error').length;
  const findingWarnings = findings.filter((f) => f.severity === 'warning').length;

  return {
    meta: {
      format: meta.format,
      fileName: meta.fileName,
      rootDeclared: meta.rootDeclared,
      eolModes: Array.from(meta.eolModes),
      lfsPatterns: meta.lfsPatterns,
    },
    totalLines: lines.length,
    rows,
    matrixItems,
    remoteItems,
    hygieneItems,
    findings,
    stats: {
      rowCount: rows.length,
      matrixCount: matrixItems.length,
      remoteCount: remoteItems.length,
      hygieneCount: hygieneItems.length,
      findingErrors,
      findingWarnings,
    },
  };
}

function buildAuditMarkdown(entries) {
  const lines = ['# EditorConfig & Git Hygiene Audit', ''];
  let totalErrors = 0;
  let totalWarnings = 0;
  for (const e of entries) {
    totalErrors += e.parsed.stats.findingErrors;
    totalWarnings += e.parsed.stats.findingWarnings;
  }
  lines.push(`- **Files audited:** ${entries.length}`);
  lines.push(`- **Errors:** ${totalErrors}`);
  lines.push(`- **Warnings:** ${totalWarnings}`);
  lines.push('');

  for (const e of entries) {
    const p = e.parsed;
    lines.push(`## ${e.fileName} (${p.meta.format})`);
    lines.push(`- Entries: ${p.stats.rowCount} | Rules: ${p.stats.matrixCount} | Remotes/LFS/Aliases: ${p.stats.remoteCount}`);
    if (!p.findings.length) {
      lines.push('- No static hygiene findings.');
    } else {
      lines.push('');
      lines.push('| Severity | Category | Rule | Line | Target | Finding |');
      lines.push('| --- | --- | --- | ---: | --- | --- |');
      for (const f of p.findings) {
        lines.push(`| ${f.severity.toUpperCase()} | ${f.category} | \`${f.rule}\` | ${f.line} | \`${f.target}\` | ${f.message.replace(/\|/g, '/')} |`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

function buildDiffMarkdown(leftName, leftParsed, rightName, rightParsed) {
  const leftKeys = new Map(leftParsed.rows.map((r) => [`${r.kind}:${r.name}`, r]));
  const rightKeys = new Map(rightParsed.rows.map((r) => [`${r.kind}:${r.name}`, r]));
  const added = [];
  const removed = [];
  const changed = [];

  for (const [k, r] of rightKeys.entries()) {
    if (!leftKeys.has(k)) added.push(r);
    else if (leftKeys.get(k).value !== r.value || leftKeys.get(k).security !== r.security) {
      changed.push({ before: leftKeys.get(k), after: r });
    }
  }
  for (const [k, r] of leftKeys.entries()) {
    if (!rightKeys.has(k)) removed.push(r);
  }

  const lines = [
    '# EditorConfig & Git Config Diff',
    '',
    `- **Baseline:** \`${leftName}\` (${leftParsed.meta.format}, ${leftParsed.stats.rowCount} entries, ${leftParsed.stats.findingErrors} errors)`,
    `- **Target:** \`${rightName}\` (${rightParsed.meta.format}, ${rightParsed.stats.rowCount} entries, ${rightParsed.stats.findingErrors} errors)`,
    `- **Added:** ${added.length} | **Removed:** ${removed.length} | **Changed:** ${changed.length}`,
    '',
    '## Added Entries',
    ...(added.length ? added.map((r) => `- \`${r.name}\` (${r.scope}): ${r.value}`) : ['- None']),
    '',
    '## Removed Entries',
    ...(removed.length ? removed.map((r) => `- \`${r.name}\` (${r.scope}): ${r.value}`) : ['- None']),
    '',
    '## Changed Entries',
    ...(changed.length ? changed.map((c) => `- \`${c.after.name}\`: \`${c.before.value}\` -> \`${c.after.value}\``) : ['- None']),
    '',
  ];
  return lines.join('\n');
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildInventoryCsv(parsed) {
  const lines = ['line,name,scope,kind,value,posture,risk'];
  for (const r of parsed.rows) {
    lines.push([r.line, r.name, r.scope, r.kind, r.value, r.security, r.risk].map(csvCell).join(','));
  }
  return lines.join('\n') + '\n';
}

function buildInventoryMarkdown(parsed, fileName) {
  const lines = [
    `# Repo Config Inventory: ${fileName}`,
    '',
    `- **Format:** ${parsed.meta.format}`,
    `- **Entries:** ${parsed.stats.rowCount}`,
    `- **Glob/Rule Matrix:** ${parsed.stats.matrixCount}`,
    `- **Remotes/LFS/Aliases:** ${parsed.stats.remoteCount}`,
    `- **Findings:** ${parsed.stats.findingErrors} error(s), ${parsed.stats.findingWarnings} warning(s)`,
    '',
    '| Line | Entry | Scope | Kind | Summary | Posture | Status |',
    '| ---: | --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of parsed.rows) {
    lines.push(`| ${r.line} | \`${r.name}\` | \`${r.scope}\` | ${r.kind} | ${r.value.replace(/\|/g, '/')} | ${r.security} | ${r.risk} |`);
  }
  lines.push('');
  return lines.join('\n');
}

module.exports = {
  parseRepoConfig,
  detectFormat,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildInventoryMarkdown,
};
