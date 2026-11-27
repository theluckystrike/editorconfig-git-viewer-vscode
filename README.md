# EditorConfig & Git Viewer for VS Code

Inspect `.editorconfig`, `.gitattributes`, `.gitconfig` and `.gitmodules` in VS Code without running `git` or any external formatter. Repository config files often accumulate missing `root = true` guards, conflicting `crlf`/`lf` line-ending rules, unquoted tabs in Makefiles, binary files missing `filter=lfs`, `sslVerify = false`, plaintext `http://` remote or submodule URLs, or embedded credentials in remote URLs. This extension parses EditorConfig and Git config files statically in plain JavaScript with zero network or subprocess calls.

![EditorConfig & Git Viewer showing glob rule precedence, EOL/indent matrix and Git hygiene audit](images/screenshot.png)

## What it opens

- `.editorconfig` and `*.editorconfig` (`root`, glob sections, `indent_style`, `indent_size`, `tab_width`, `end_of_line`, `charset`, `trim_trailing_whitespace`, `insert_final_newline`, `max_line_length`).
- `.gitattributes` and `*.gitattributes` (`text`, `eol`, `binary`, `filter=lfs`, `diff`, `merge`, `linguist-*`, `export-ignore`).
- `.gitconfig` and `*.gitconfig` (`[user]`, `[core]`, `[remote]`, `[http]`, `[credential]`, `[alias]`, `[url]`, `[commit]`, `[includeIf]`).
- `.gitmodules` (`[submodule "..."]` path, url, branch, shallow, update).
- Any matching file via the Command Palette or Explorer context menu (Open in EditorConfig & Git Viewer).
- Nothing to install, no `git` subprocess invoked, no cloud or network calls.

## The free part

- Config summary bar: shows format (`EditorConfig`, `Git Attributes`, `Git Config`, or `Git Submodules`), line count, total entries, glob/rule count, LFS/remote/alias summary, hygiene checks, and static findings.
- Entries table: lists every glob section, file attribute pattern, git section, alias, remote, or submodule with scope, summary, posture, and finding status.
- Glob & Rule Matrix view: shows effective formatting properties (`indent`, `eol`, `charset`, `trim`, `newline`) or Git attribute flags (`text`, `eol`, `lfs`, `merge`, `linguist`) side by side.
- Remotes, Aliases & LFS view: summarizes Git remotes, submodule URLs, shell aliases, and Git LFS tracked globs in one table.
- Repo Hygiene view: flags missing `root = true`, conflicting EOL settings, `sslVerify = false`, `credential.helper = store` (plaintext disk tokens), embedded credentials in URLs, plaintext `http://` remotes/submodules, and `autocrlf = false` mismatches.

## The Pro tools, with 1 free try

Pro adds the audit, diff and export steps: generate a Markdown glob precedence, EOL, LFS and Git credential hygiene audit for one file or a folder, compare two EditorConfig or Git config files in Markdown, or export Markdown and CSV inventories locally. Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not plain text

Monorepo `.editorconfig`, `.gitattributes` and `.gitconfig` files grow across dozens of glob sections and overrides, making it easy to miss a missing `root = true`, a `sslVerify = false` override, or an unpinned `http://` submodule. A local visual inspector puts the rule matrix, remotes/LFS summary and hygiene findings on one screen.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-editorconfig-git-viewer/](https://vscode.zovo.one/extensions/zovo-editorconfig-git-viewer/), browse all Zovo VS Code extensions at [vscode.zovo.one](https://vscode.zovo.one/), or explore [Zovo Pro](https://vscode.zovo.one/pro/).
