'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  parseRepoConfig,
  detectFormat,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildInventoryMarkdown,
} = require('../src/edcfgview');
const { EdcfgViewModel } = require('../src/view');
const { editorHtml, csp } = require('../src/html');

const sampleEc = fs.readFileSync(path.join(__dirname, '..', 'samples', '.editorconfig'), 'utf8');
const sampleAttr = fs.readFileSync(path.join(__dirname, '..', 'samples', '.gitattributes'), 'utf8');
const sampleCfg = fs.readFileSync(path.join(__dirname, '..', 'samples', '.gitconfig'), 'utf8');
const sampleMod = fs.readFileSync(path.join(__dirname, '..', 'samples', '.gitmodules'), 'utf8');

describe('edcfgview parser and auditor', () => {
  it('detects EditorConfig, Git Attributes, Git Config and Git Submodules formats', () => {
    assert.equal(detectFormat(sampleEc, '.editorconfig'), 'EditorConfig');
    assert.equal(detectFormat(sampleAttr, '.gitattributes'), 'Git Attributes');
    assert.equal(detectFormat(sampleCfg, '.gitconfig'), 'Git Config');
    assert.equal(detectFormat(sampleMod, '.gitmodules'), 'Git Submodules');
  });

  it('parses .editorconfig globs and flags Makefile space indent and UTF-8 BOM', () => {
    const parsed = parseRepoConfig(sampleEc, '.editorconfig');
    assert.equal(parsed.meta.format, 'EditorConfig');
    assert.equal(parsed.meta.rootDeclared, true);
    assert.ok(parsed.stats.rowCount >= 6);
    assert.ok(parsed.stats.matrixCount >= 5);
    const rules = parsed.findings.map((f) => f.rule);
    assert.ok(rules.includes('editorconfig-makefile-spaces'));
    assert.ok(rules.includes('editorconfig-utf8-bom'));
  });

  it('parses .gitattributes LFS and flags binary marked text and LFS missing -text', () => {
    const parsed = parseRepoConfig(sampleAttr, '.gitattributes');
    assert.equal(parsed.meta.format, 'Git Attributes');
    assert.equal(parsed.meta.lfsPatterns, 2);
    const rules = parsed.findings.map((f) => f.rule);
    assert.ok(rules.includes('gitattr-binary-marked-text'));
    assert.ok(rules.includes('gitattr-lfs-missing-notext'));
  });

  it('parses .gitconfig and flags sslVerify=false, credential store, http URL, embedded creds and destructive alias', () => {
    const parsed = parseRepoConfig(sampleCfg, '.gitconfig');
    assert.equal(parsed.meta.format, 'Git Config');
    const rules = parsed.findings.map((f) => f.rule);
    assert.ok(rules.includes('git-sslverify-disabled'));
    assert.ok(rules.includes('git-plaintext-credential-store'));
    assert.ok(rules.includes('git-plaintext-http-url'));
    assert.ok(rules.includes('git-embedded-url-credentials'));
    assert.ok(rules.includes('git-destructive-shell-alias'));
  });

  it('parses .gitmodules and flags plaintext http submodule URL', () => {
    const parsed = parseRepoConfig(sampleMod, '.gitmodules');
    assert.equal(parsed.meta.format, 'Git Submodules');
    assert.equal(parsed.stats.remoteCount, 2);
    const rules = parsed.findings.map((f) => f.rule);
    assert.ok(rules.includes('git-plaintext-http-url'));
  });

  it('filters view model rows by kind and text', () => {
    const parsed = parseRepoConfig(sampleEc, '.editorconfig');
    const vm = new EdcfgViewModel(parsed, '.editorconfig', Buffer.byteLength(sampleEc));
    assert.equal(vm.totalCount(), parsed.rows.length);
    const fCount = vm.setFilter({ kind: 'findings', text: '' });
    assert.ok(fCount >= 2);
    const gCount = vm.setFilter({ kind: 'glob', text: 'makefile' });
    assert.equal(gCount, 1);
    const det = vm.detail(vm.rows(0, 10)[0].index);
    assert.equal(det.name, '[Makefile]');
  });

  it('generates audit, diff, CSV and Markdown inventory reports', () => {
    const p1 = parseRepoConfig(sampleEc, '.editorconfig');
    const p2 = parseRepoConfig(sampleCfg, '.gitconfig');
    const audit = buildAuditMarkdown([{ fileName: '.editorconfig', parsed: p1 }]);
    assert.match(audit, /EditorConfig & Git Hygiene Audit/);
    assert.match(audit, /editorconfig-makefile-spaces/);
    const diff = buildDiffMarkdown('.editorconfig', p1, '.gitconfig', p2);
    assert.match(diff, /EditorConfig & Git Config Diff/);
    const csv = buildInventoryCsv(p1);
    assert.match(csv, /line,name,scope,kind,value,posture,risk/);
    const md = buildInventoryMarkdown(p1, '.editorconfig');
    assert.match(md, /Repo Config Inventory: \.editorconfig/);
  });

  it('renders strict CSP HTML with nonce', () => {
    const policy = csp('vscode-resource:', 'abc123');
    assert.match(policy, /default-src 'none'/);
    assert.match(policy, /script-src 'nonce-abc123'/);
    const html = editorHtml({ cspSource: 'vscode-resource:', script: 'viewer.js', styleUri: 'viewer.css', title: '.editorconfig', nonce: 'abc123' });
    assert.match(html, /Content-Security-Policy/);
    assert.match(html, /\.editorconfig/);
  });
});
