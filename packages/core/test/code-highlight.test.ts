import { describe, expect, it } from 'vitest';
import {
  CODE_LANGUAGES, codeLanguageLabel, languageTagFromClass, normalizeCodeLanguage, tokenizeCode, type CodeToken,
} from '../src/index';

function sliceTokens(code: string, tokens: CodeToken[]) {
  // Verify token ranges stay valid, sorted and non-overlapping.
  let prevEnd = 0;
  for (const t of tokens) {
    expect(t.start).toBeGreaterThanOrEqual(prevEnd);
    expect(t.end).toBeGreaterThan(t.start);
    expect(t.end).toBeLessThanOrEqual(code.length);
    prevEnd = t.end;
  }
  return tokens.map((t) => [t.kind, code.slice(t.start, t.end)] as const);
}

describe('code-highlight language registry', () => {
  it('resolves canonical IDs and common Markdown aliases', () => {
    expect(normalizeCodeLanguage('')).toBe('plaintext');
    expect(normalizeCodeLanguage('   ')).toBe('plaintext');
    expect(normalizeCodeLanguage('sh')).toBe('bash');
    expect(normalizeCodeLanguage('CMD')).toBe('batch');
    expect(normalizeCodeLanguage('bat')).toBe('batch');
    expect(normalizeCodeLanguage('ps1')).toBe('powershell');
    expect(normalizeCodeLanguage('pwsh')).toBe('powershell');
    expect(normalizeCodeLanguage('ios')).toBe('cisco');
    expect(normalizeCodeLanguage('IOS-XE')).toBe('cisco');
    expect(normalizeCodeLanguage('py')).toBe('python');
    expect(normalizeCodeLanguage('pl')).toBe('perl');
    expect(normalizeCodeLanguage('yml')).toBe('yaml');
    expect(normalizeCodeLanguage('toml')).toBe('ini');
    expect(normalizeCodeLanguage('html')).toBe('xml');
    expect(normalizeCodeLanguage('rust')).toBeNull();
    expect(CODE_LANGUAGES.length).toBeGreaterThanOrEqual(12);
  });

  it('extracts language tags from element class strings and formats labels', () => {
    expect(languageTagFromClass('language-powershell')).toBe('powershell');
    expect(languageTagFromClass('foo lang-ios-xe bar')).toBe('ios-xe');
    expect(languageTagFromClass('nw-note')).toBe('');
    expect(codeLanguageLabel('ios-xe')).toBe('Cisco IOS');
    expect(codeLanguageLabel('cmd')).toBe('CMD / Batch');
    expect(codeLanguageLabel('')).toBe('Plain text');
    expect(codeLanguageLabel('rust')).toBe('rust');
  });
});

describe('tokenizeCode grammars', () => {
  it('tokenizes Cisco IOS / IOS-XE configurations, interfaces, IPs and ACLs', () => {
    const ios = [
      '! Core uplink configuration',
      'SW-Core01(config)# interface TenGigabitEthernet1/0/1',
      ' description "Uplink to R1"',
      ' ip address 10.20.30.1 255.255.255.0',
      ' ipv6 address 2001:db8:10::1/64',
      ' no shutdown',
      'access-list 101 remark Allow HTTPS',
      'access-list 101 permit tcp any host 10.0.0.5 eq 443',
      'access-list 101 deny ip any any',
    ].join('\n');
    const pairs = sliceTokens(ios, tokenizeCode('ios-xe', ios));
    expect(pairs).toContainEqual(['comment', '! Core uplink configuration']);
    expect(pairs).toContainEqual(['type', 'SW-Core01(config)#']);
    expect(pairs).toContainEqual(['keyword', 'interface']);
    expect(pairs).toContainEqual(['variable', 'TenGigabitEthernet1/0/1']);
    expect(pairs).toContainEqual(['string', '"Uplink to R1"']);
    expect(pairs).toContainEqual(['number', '10.20.30.1']);
    expect(pairs).toContainEqual(['number', '255.255.255.0']);
    expect(pairs).toContainEqual(['number', '2001:db8:10::1/64']);
    expect(pairs).toContainEqual(['operator', 'no']);
    expect(pairs).toContainEqual(['operator', 'shutdown']);
    expect(pairs).toContainEqual(['string', 'permit']);
    expect(pairs).toContainEqual(['operator', 'deny']);
  });

  it('tokenizes Windows CMD / Batch scripts', () => {
    const cmd = [
      '@echo off',
      'REM Backup script',
      ':: Check target',
      ':start',
      'if "%COMPUTERNAME%"=="SRV01" (',
      '  robocopy "%~dp0src" "D:\\dst" /MIR /R:2',
      '  goto :eof',
      ')',
    ].join('\n');
    const pairs = sliceTokens(cmd, tokenizeCode('cmd', cmd));
    expect(pairs).toContainEqual(['type', '@']);
    expect(pairs).toContainEqual(['command', 'echo']);
    expect(pairs).toContainEqual(['keyword', 'off']);
    expect(pairs).toContainEqual(['comment', 'REM Backup script']);
    expect(pairs).toContainEqual(['comment', ':: Check target']);
    expect(pairs).toContainEqual(['type', ':start']);
    expect(pairs).toContainEqual(['variable', '%COMPUTERNAME%']);
    expect(pairs).toContainEqual(['command', 'robocopy']);
    expect(pairs).toContainEqual(['operator', '/MIR']);
    expect(pairs).toContainEqual(['keyword', 'goto']);
    expect(pairs).toContainEqual(['type', ':eof']);
  });

  it('tokenizes PowerShell scripts', () => {
    const ps1 = [
      '<# Header #>',
      '[CmdletBinding()]',
      'param([string]$ComputerName = "localhost")',
      'Get-ChildItem -Path $env:TEMP -Recurse | Where-Object { $_.Length -gt 10mb } # filter',
    ].join('\n');
    const pairs = sliceTokens(ps1, tokenizeCode('ps1', ps1));
    expect(pairs).toContainEqual(['comment', '<# Header #>']);
    expect(pairs).toContainEqual(['type', '[CmdletBinding()]']);
    expect(pairs).toContainEqual(['keyword', 'param']);
    expect(pairs).toContainEqual(['type', '[string]']);
    expect(pairs).toContainEqual(['variable', '$ComputerName']);
    expect(pairs).toContainEqual(['command', 'Get-ChildItem']);
    expect(pairs).toContainEqual(['operator', '-Path']);
    expect(pairs).toContainEqual(['variable', '$env:TEMP']);
    expect(pairs).toContainEqual(['operator', '-gt']);
    expect(pairs).toContainEqual(['number', '10mb']);
    expect(pairs).toContainEqual(['comment', '# filter']);
  });

  it('tokenizes Linux Bash without treating ${#arr} as a comment', () => {
    const sh = [
      '#!/usr/bin/env bash',
      'set -euo pipefail # strict mode',
      'count=${#items[@]}',
      'if [[ -n "$HOME" ]]; then sudo apt update && echo 42; fi',
    ].join('\n');
    const pairs = sliceTokens(sh, tokenizeCode('bash', sh));
    expect(pairs).toContainEqual(['type', '#!/usr/bin/env bash']);
    expect(pairs).toContainEqual(['comment', '# strict mode']);
    expect(pairs).toContainEqual(['variable', '${#items[@]}']);
    expect(pairs).toContainEqual(['keyword', 'if']);
    expect(pairs).toContainEqual(['command', 'sudo']);
    expect(pairs).toContainEqual(['command', 'apt']);
    expect(pairs).toContainEqual(['number', '42']);
  });

  it('tokenizes Python and Perl scripts', () => {
    const py = '@staticmethod\ndef check(x: int) -> bool:\n    """doc"""\n    return f"v={x}" != "" # ok';
    const pyPairs = sliceTokens(py, tokenizeCode('py', py));
    expect(pyPairs).toContainEqual(['operator', '@staticmethod']);
    expect(pyPairs).toContainEqual(['keyword', 'def']);
    expect(pyPairs).toContainEqual(['command', 'check']);
    expect(pyPairs).toContainEqual(['type', 'int']);
    expect(pyPairs).toContainEqual(['string', '"""doc"""']);
    expect(pyPairs).toContainEqual(['string', 'f"v={x}"']);
    expect(pyPairs).toContainEqual(['comment', '# ok']);

    const pl = '#!/usr/bin/perl\nuse strict;\nsub clean {\n  my ($s, @items, %map) = @_;\n  $s =~ s/foo/bar/gi;\n  return $s;\n}';
    const plPairs = sliceTokens(pl, tokenizeCode('perl', pl));
    expect(plPairs).toContainEqual(['type', '#!/usr/bin/perl']);
    expect(plPairs).toContainEqual(['keyword', 'use']);
    expect(plPairs).toContainEqual(['command', 'strict']);
    expect(plPairs).toContainEqual(['keyword', 'sub']);
    expect(plPairs).toContainEqual(['command', 'clean']);
    expect(plPairs).toContainEqual(['variable', '$s']);
    expect(plPairs).toContainEqual(['variable', '@items']);
    expect(plPairs).toContainEqual(['variable', '%map']);
    expect(plPairs).toContainEqual(['operator', '=~']);
    expect(plPairs).toContainEqual(['string', 's/foo/bar/gi']);
  });

  it('tokenizes JSON, YAML, INI, SQL and HTML/XML (including > inside quoted attributes)', () => {
    const json = '{"port": 7732, "enabled": true}';
    expect(sliceTokens(json, tokenizeCode('json', json))).toEqual([
      ['variable', '"port"'],
      ['number', '7732'],
      ['variable', '"enabled"'],
      ['keyword', 'true'],
    ]);

    const yaml = '---\nsemantic_search: false # off\nport: 7731';
    const yamlPairs = sliceTokens(yaml, tokenizeCode('yaml', yaml));
    expect(yamlPairs).toContainEqual(['type', '---']);
    expect(yamlPairs).toContainEqual(['variable', 'semantic_search']);
    expect(yamlPairs).toContainEqual(['keyword', 'false']);
    expect(yamlPairs).toContainEqual(['comment', '# off']);

    const ini = '[service]\nport = 8080 ; http';
    const iniPairs = sliceTokens(ini, tokenizeCode('ini', ini));
    expect(iniPairs).toContainEqual(['keyword', '[service]']);
    expect(iniPairs).toContainEqual(['variable', 'port']);
    expect(iniPairs).toContainEqual(['number', '8080']);
    expect(iniPairs).toContainEqual(['comment', '; http']);

    const sql = "SELECT id, COUNT(*) FROM notes WHERE tag = 'ios'; -- query";
    const sqlPairs = sliceTokens(sql, tokenizeCode('sql', sql));
    expect(sqlPairs).toContainEqual(['keyword', 'SELECT']);
    expect(sqlPairs).toContainEqual(['type', 'COUNT']);
    expect(sqlPairs).toContainEqual(['string', "'ios'"]);
    expect(sqlPairs).toContainEqual(['comment', '-- query']);

    const xml = '<!-- c --><div title="a > b" data-x=\'1\'>&amp;</div>';
    const xmlPairs = sliceTokens(xml, tokenizeCode('html', xml));
    expect(xmlPairs).toContainEqual(['comment', '<!-- c -->']);
    expect(xmlPairs).toContainEqual(['keyword', '<div']);
    expect(xmlPairs).toContainEqual(['variable', 'title']);
    expect(xmlPairs).toContainEqual(['string', '"a > b"']);
    expect(xmlPairs).toContainEqual(['number', '&amp;']);
    expect(xmlPairs).toContainEqual(['keyword', '</div>']);

    expect(tokenizeCode('plaintext', 'echo 1')).toEqual([]);
    expect(tokenizeCode('unknown', 'echo 1')).toEqual([]);
  });
});
