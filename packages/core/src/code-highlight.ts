// Lightweight zero-dependency syntax tokenizer and language registry for editor code blocks (T182).
// Produces character-offset spans over plain code text so the editor can highlight via CSS Custom Highlight API without mutating note HTML.

export type CodeLanguageId =
  | 'plaintext'
  | 'bash'
  | 'batch'
  | 'powershell'
  | 'cisco'
  | 'python'
  | 'perl'
  | 'json'
  | 'yaml'
  | 'ini'
  | 'sql'
  | 'xml';

export interface CodeLanguage {
  id: CodeLanguageId;
  label: string;
  aliases: readonly string[];
}

export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  { id: 'plaintext', label: 'Plain text', aliases: ['plain', 'text', 'txt', 'none'] },
  { id: 'bash', label: 'Bash', aliases: ['sh', 'shell', 'zsh'] },
  { id: 'batch', label: 'CMD / Batch', aliases: ['cmd', 'bat', 'dos'] },
  { id: 'powershell', label: 'PowerShell', aliases: ['ps1', 'pwsh', 'posh'] },
  { id: 'cisco', label: 'Cisco IOS', aliases: ['ios', 'ios-xe', 'iosxe', 'cisco-ios'] },
  { id: 'python', label: 'Python', aliases: ['py', 'python3'] },
  { id: 'perl', label: 'Perl', aliases: ['pl'] },
  { id: 'json', label: 'JSON', aliases: ['jsonc', 'jsonl'] },
  { id: 'yaml', label: 'YAML', aliases: ['yml'] },
  { id: 'ini', label: 'INI / Conf', aliases: ['conf', 'cfg', 'toml', 'properties'] },
  { id: 'sql', label: 'SQL', aliases: ['sqlite', 'postgres', 'postgresql', 'plsql', 'tsql'] },
  { id: 'xml', label: 'HTML / XML', aliases: ['html', 'markup', 'svg', 'xhtml'] },
];

export const TOKEN_KINDS = ['comment', 'keyword', 'string', 'variable', 'command', 'number', 'operator', 'type'] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];

export interface CodeToken {
  kind: TokenKind;
  start: number;
  end: number;
}

/** Cap highlighting on huge pasted logs so typing never stalls. */
export const MAX_HIGHLIGHT_CHARS = 100_000;

const BY_ALIAS = new Map<string, CodeLanguageId>();
for (const lang of CODE_LANGUAGES) {
  BY_ALIAS.set(lang.id, lang.id);
  for (const alias of lang.aliases) BY_ALIAS.set(alias, lang.id);
}

/** Resolves a known language ID or alias (case-insensitive); returns `'plaintext'` for empty input and `null` for unknown tags. */
export function normalizeCodeLanguage(raw: string | null | undefined): CodeLanguageId | null {
  const key = (raw ?? '').trim().toLowerCase();
  if (!key) return 'plaintext';
  return BY_ALIAS.get(key) ?? null;
}

const LANG_CLASS_RE = /(?:^|\s)lang(?:uage)?-([\w-]+)(?=\s|$)/i;

/** Reads the raw `language-<tag>` name from a class string (`''` when none is present). */
export function languageTagFromClass(className: string): string {
  return LANG_CLASS_RE.exec(className)?.[1] ?? '';
}

/** Human-readable label for a raw language tag (known label, `'Plain text'` when empty, or the raw tag itself). */
export function codeLanguageLabel(tag: string): string {
  const id = normalizeCodeLanguage(tag);
  if (!id) return tag;
  return CODE_LANGUAGES.find((l) => l.id === id)!.label;
}

interface Rule {
  kind?: TokenKind;
  pattern: RegExp;
  /** Match only at index 0 or right after `\n`. */
  lineStart?: boolean;
  /** Match only at index 0 or when the preceding character satisfies this predicate. */
  prev?: (ch: string) => boolean;
  /** Optional sub-emitter for composite matches (e.g. XML tags or key-value pairs). */
  emit?: (match: RegExpExecArray, offset: number, out: CodeToken[]) => void;
}

const sticky = (re: RegExp): RegExp => (re.sticky ? re : new RegExp(re.source, `${re.flags.replace(/g/g, '')}y`));

const words = (list: readonly string[], caseInsensitive = false): RegExp =>
  new RegExp(`\\b(?:${list.join('|')})\\b`, caseInsensitive ? 'iy' : 'y');

const isSpaceOrDelim = (ch: string) => /[\s;|&({[=,:]/.test(ch);
const isFlagBoundary = (ch: string) => /[\s;|&({["']/.test(ch);
const isNotWord = (ch: string) => !/[\w$]/.test(ch);

const NUMBER_COMMON = sticky(/\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?)\b/);
const DQ_STRING = sticky(/"(?:\\[\s\S]|[^"\\\n])*"/);
const SQ_STRING = sticky(/'(?:\\[\s\S]|[^'\\\n])*'/);
const DQ_MULTILINE = sticky(/"(?:\\[\s\S]|[^"\\])*"/);
const SQ_RAW_MULTILINE = sticky(/'(?:''|[^'])*'/);

const BASH_RULES: readonly Rule[] = [
  { kind: 'type', lineStart: true, pattern: sticky(/#![^\n]*/) },
  { kind: 'comment', prev: (ch) => isSpaceOrDelim(ch), pattern: sticky(/#[^\n]*/) },
  { kind: 'string', pattern: sticky(/\$'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|'[^']*'/) },
  { kind: 'variable', pattern: sticky(/\$\{[A-Za-z_#@*?!$0-9][^\n}]*\}|\$[A-Za-z_]\w*|\$[0-9#@*?!$-]/) },
  { kind: 'operator', prev: isFlagBoundary, pattern: sticky(/--?[A-Za-z0-9][\w-]*/) },
  {
    kind: 'keyword',
    pattern: words([
      'if', 'then', 'else', 'elif', 'fi', 'case', 'esac', 'for', 'select', 'while', 'until', 'do', 'done',
      'in', 'function', 'time', 'coproc', 'return', 'exit', 'break', 'continue', 'local', 'declare',
      'typeset', 'readonly', 'export', 'unset', 'set', 'shopt',
    ]),
  },
  {
    kind: 'command',
    pattern: words([
      'echo', 'printf', 'read', 'cd', 'pwd', 'ls', 'cp', 'mv', 'rm', 'mkdir', 'rmdir', 'touch', 'chmod', 'chown',
      'ln', 'cat', 'head', 'tail', 'less', 'grep', 'egrep', 'fgrep', 'rg', 'sed', 'awk', 'cut', 'tr', 'sort',
      'uniq', 'wc', 'find', 'xargs', 'tar', 'gzip', 'gunzip', 'zip', 'unzip', 'curl', 'wget', 'ssh', 'scp',
      'rsync', 'sudo', 'su', 'apt', 'apt-get', 'dpkg', 'dnf', 'yum', 'pacman', 'zypper', 'systemctl',
      'journalctl', 'service', 'ip', 'ss', 'netstat', 'ping', 'dig', 'nslookup', 'traceroute', ' nmcli', 'ufw',
      'iptables', 'nft', 'mount', 'umount', 'df', 'du', 'lsblk', 'ps', 'top', 'kill', 'pkill', 'git', 'docker',
      'jq', 'tee', 'mktemp', 'gpg', 'openssl', 'test', 'source', 'eval', 'exec', 'trap', 'wait', 'shift', 'true', 'false',
    ].map((w) => w.trim())),
  },
  { kind: 'operator', pattern: sticky(/&&|\|\||;;|<<-?|>>|[<>]&[0-9-]|[0-9]*>>?|[|&]/) },
  { kind: 'number', pattern: NUMBER_COMMON },
];

const BATCH_VAR_IN_STR = /%%~?[a-zA-Z]*[a-zA-Z]|%~?[a-zA-Z0-9]*[0-9*]|%[A-Za-z_][\w.-]*%|![A-Za-z_][\w.-]*!/g;

const BATCH_RULES: readonly Rule[] = [
  { kind: 'comment', lineStart: true, pattern: sticky(/[ \t]*(?:rem\b|::)[^\n]*/i) },
  { kind: 'comment', prev: (ch) => /[&(|]/.test(ch), pattern: sticky(/[ \t]*rem\b[^\n)&|]*/i) },
  {
    lineStart: true,
    pattern: sticky(/([ \t]*)(:[A-Za-z_][\w.-]*)/),
    emit: (m, offset, out) => out.push({ kind: 'type', start: offset + m[1].length, end: offset + m[0].length }),
  },
  { kind: 'type', prev: (ch) => /[\s(]/.test(ch), pattern: sticky(/@(?=[A-Za-z])/) },
  { kind: 'variable', pattern: sticky(/%%~?[a-zA-Z]*[a-zA-Z]|%~?[a-zA-Z0-9]*[0-9*]|%[A-Za-z_][\w.-]*%|![A-Za-z_][\w.-]*!/) },
  {
    pattern: DQ_STRING,
    emit: (m, offset, out) => {
      const raw = m[0];
      let cursor = 0;
      BATCH_VAR_IN_STR.lastIndex = 0;
      for (let vm = BATCH_VAR_IN_STR.exec(raw); vm; vm = BATCH_VAR_IN_STR.exec(raw)) {
        if (vm.index > cursor) out.push({ kind: 'string', start: offset + cursor, end: offset + vm.index });
        out.push({ kind: 'variable', start: offset + vm.index, end: offset + vm.index + vm[0].length });
        cursor = vm.index + vm[0].length;
      }
      if (cursor < raw.length) out.push({ kind: 'string', start: offset + cursor, end: offset + raw.length });
    },
  },
  { kind: 'operator', prev: (ch) => /[\s"()]/.test(ch), pattern: sticky(/\/[A-Za-z?][\w:-]*/) },
  {
    pattern: sticky(/\b(goto|call)([ \t]+)(:?[A-Za-z_][\w.-]*)/i),
    emit: (m, offset, out) => {
      out.push({ kind: 'keyword', start: offset, end: offset + m[1].length });
      const labelStart = offset + m[1].length + m[2].length;
      out.push({ kind: 'type', start: labelStart, end: labelStart + m[3].length });
    },
  },
  {
    kind: 'keyword',
    pattern: words([
      'if', 'else', 'exist', 'not', 'defined', 'errorlevel', 'cmdextversion', 'equ', 'neq', 'lss', 'leq', 'gtr', 'geq',
      'for', 'in', 'do', 'goto', 'call', 'exit', 'setlocal', 'endlocal', 'enabledelayedexpansion', 'disabledelayedexpansion',
      'enableextensions', 'on', 'off', 'nul', 'eof',
    ], true),
  },
  {
    kind: 'command',
    pattern: words([
      'echo', 'set', 'cd', 'chdir', 'pushd', 'popd', 'dir', 'copy', 'xcopy', 'robocopy', 'move', 'del', 'erase',
      'rd', 'rmdir', 'md', 'mkdir', 'ren', 'rename', 'type', 'find', 'findstr', 'more', 'sort', 'cls', 'pause',
      'title', 'color', 'start', 'tasklist', 'taskkill', 'net', 'netsh', 'ipconfig', 'ping', 'tracert', 'pathping',
      'nslookup', 'arp', 'route', 'sc', 'reg', 'schtasks', 'icacls', 'takeown', 'attrib', 'mklink', 'where',
      'timeout', 'choice', 'shift', 'ver', 'vol', 'assoc', 'ftype', 'chcp', 'powershell', 'pwsh', 'cmd', 'winget', 'msiexec',
    ], true),
  },
  { kind: 'operator', pattern: sticky(/&&|\|\||[0-9]*>>?|[0-9]*<&[0-9]|[0-9]*>&[0-9]|==/) },
  { kind: 'number', pattern: NUMBER_COMMON },
];

const POWERSHELL_RULES: readonly Rule[] = [
  { kind: 'comment', pattern: sticky(/<#[\s\S]*?#>/) },
  { kind: 'comment', prev: isSpaceOrDelim, pattern: sticky(/#[^\n]*/) },
  { kind: 'string', pattern: sticky(/@"[\s\S]*?"@|@'[\s\S]*?'@|"(?:`[\s\S]|[^"\n])*"/) },
  { kind: 'string', pattern: SQ_RAW_MULTILINE },
  { kind: 'variable', pattern: sticky(/\$\{[^}\n]+\}|\$(?:[A-Za-z_][\w]*:)?[A-Za-z_?^][\w]*|\$[$?^_]/) },
  { kind: 'type', prev: (ch) => !/[\w)\]]/.test(ch), pattern: sticky(/\[[A-Za-z_][^\n\]]*\]/) },
  {
    kind: 'keyword',
    pattern: words([
      'if', 'elseif', 'else', 'switch', 'foreach', 'for', 'while', 'do', 'until', 'break', 'continue', 'return',
      'exit', 'function', 'filter', 'param', 'dynamicparam', 'begin', 'process', 'end', 'clean', 'try', 'catch',
      'finally', 'throw', 'trap', 'class', 'enum', 'using', 'workflow', 'in', 'hidden', 'static',
    ], true),
  },
  { kind: 'command', pattern: sticky(/\b[A-Za-z]+-[A-Za-z]\w*\b/) },
  { kind: 'operator', prev: isFlagBoundary, pattern: sticky(/-[A-Za-z][\w-]*/) },
  { kind: 'number', pattern: sticky(/\b(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?:kb|mb|gb|tb|pb)?\b/i) },
];

const CISCO_INTERFACES = sticky(
  /\b(?:(?:Ten|TwentyFive|Forty|Hundred|Two|Five)?GigabitEthernet|(?:TwentyFive|Forty|Hundred)?GigE|AppGigabitEthernet|FastEthernet|Ethernet|Port-channel|Loopback|Tunnel|Vlan|BDI|BVI|Dialer|Virtual-Template|Virtual-Access|Serial|Cellular|Async|Mgmt|Management|Wlan-GigabitEthernet|Null|Gi|Te|Twe|Fo|Hu|Fa|Eth?|Po|Lo|Tu|Vl|Se)\d+(?:\/\d+)*(?:\.\d+)?(?::\d+)?\b/i,
);

const CISCO_RULES: readonly Rule[] = [
  { kind: 'comment', lineStart: true, pattern: sticky(/[ \t]*![^\n]*/) },
  { kind: 'comment', pattern: sticky(/\bremark\b[^\n]*/i) },
  { kind: 'type', lineStart: true, pattern: sticky(/[A-Za-z0-9_.-]+(?:\([A-Za-z0-9_.-]+\))?[#>](?=\s|$)/) },
  { kind: 'string', pattern: DQ_STRING },
  { kind: 'variable', pattern: CISCO_INTERFACES },
  {
    kind: 'number',
    pattern: sticky(
      /\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b|\b[0-9a-fA-F]{4}\.[0-9a-fA-F]{4}\.[0-9a-fA-F]{4}\b|(?:\b[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4})*::(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4})*)?|::(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4})*)?|\b(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4})(?:\/\d{1,3})?/,
    ),
  },
  {
    kind: 'operator',
    pattern: words([
      'no', 'shutdown', 'shut', 'deny', 'drop', 'reject', 'errdisable', 'reload', 'erase', 'clear',
    ], true),
  },
  { kind: 'string', pattern: words(['permit'], true) },
  {
    kind: 'keyword',
    pattern: words([
      'interface', 'int', 'router', 'ip', 'ipv6', 'vlan', 'line', 'crypto', 'access-list', 'route-map', 'policy-map',
      'class-map', 'service-policy', 'aaa', 'snmp-server', 'ntp', 'logging', 'spanning-tree', 'span', 'channel-group',
      'vrf', 'address-family', 'bgp', 'ospf', 'ospfv3', 'eigrp', 'isis', 'rip', 'standby', 'vrrp', 'glbp', 'track',
      'ipsec', 'isakmp', 'ikev2', 'keyring', 'hostname', 'enable', 'username', 'service', 'banner', 'archive',
      'kron', 'event', 'sla', 'monitor', 'dot1x', 'mab', 'radius', 'tacacs', 'dhcp', 'nat', 'zone', 'object-group',
      'license', 'platform', 'boot', 'redundancy', 'stackwise-virtual', 'cts', 'macsec', 'ptp', 'qos', 'mls',
    ], true),
  },
  {
    kind: 'command',
    pattern: words([
      'show', 'sh', 'configure', 'conf', 'terminal', 'term', 'write', 'wr', 'memory', 'mem', 'copy',
      'running-config', 'run', 'startup-config', 'start', 'ping', 'traceroute', 'ssh', 'telnet', 'debug', 'undebug',
      'address', 'add', 'route', 'default-gateway', 'helper-address', 'name-server', 'domain', 'domain-name',
      'lookup', 'switchport', 'switch', 'sw', 'mode', 'trunk', 'access', 'acc', 'allowed', 'native', 'nonegotiate',
      'voice', 'port-security', 'neighbor', 'nei', 'network', 'area', 'remote-as', 'update-source', 'next-hop-self',
      'activate', 'redistribute', 'default-information', 'originate', 'passive-interface', 'router-id',
      'description', 'desc', 'encapsulation', 'encap', 'dot1Q', 'inside', 'outside', 'source', 'static', 'list',
      'pool', 'overload', 'transport', 'trans', 'input', 'output', 'login', 'local', 'secret', 'sec', 'password',
      'pass', 'privilege', 'priv', 'exec-timeout', 'synchronous', 'sync', 'portfast', 'portf', 'bpduguard', 'root',
      'guard', 'mst', 'rapid-pvst', 'etherchannel', 'lacp', 'pagp', 'active', 'passive', 'desirable', 'auto', 'mtu',
      'tcp', 'adjust-mss', 'bandwidth', 'delay', 'duplex', 'speed', 'full', 'half', 'keepalive', 'clock', 'timezone',
      'summer-time', 'recurring', 'server', 'community', 'trap', 'host', 'version', 'auth', 'priv', 'sequence',
      'match', 'set', 'extended', 'standard', 'any', 'eq', 'gt', 'lt', 'range', 'established', 'log', 'exit', 'end',
    ], true),
  },
  { kind: 'number', pattern: sticky(/\b\d+\b/) },
];

const PYTHON_RULES: readonly Rule[] = [
  { kind: 'comment', pattern: sticky(/#[^\n]*/) },
  {
    kind: 'string',
    pattern: sticky(/(?:[fFrRbBuU]{1,2})?(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')/),
  },
  { kind: 'operator', prev: isSpaceOrDelim, pattern: sticky(/@[A-Za-z_][\w.]*/) },
  {
    pattern: sticky(/\b(def|class)([ \t]+)([A-Za-z_]\w*)/),
    emit: (m, offset, out) => {
      out.push({ kind: 'keyword', start: offset, end: offset + m[1].length });
      const nameStart = offset + m[1].length + m[2].length;
      out.push({ kind: m[1] === 'class' ? 'type' : 'command', start: nameStart, end: nameStart + m[3].length });
    },
  },
  {
    kind: 'keyword',
    pattern: words([
      'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except',
      'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'match', 'case', 'nonlocal', 'not',
      'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'True', 'False', 'None',
    ]),
  },
  {
    kind: 'type',
    pattern: words([
      'int', 'str', 'float', 'bool', 'bytes', 'bytearray', 'list', 'dict', 'set', 'frozenset', 'tuple', 'object',
      'type', 'Exception', 'BaseException', 'ValueError', 'TypeError', 'KeyError', 'IndexError', 'RuntimeError',
      'OSError', 'IOError', 'FileNotFoundError', 'StopIteration', 'self', 'cls',
    ]),
  },
  {
    kind: 'command',
    pattern: words([
      'print', 'len', 'range', 'enumerate', 'zip', 'map', 'filter', 'open', 'isinstance', 'issubclass', 'getattr',
      'setattr', 'hasattr', 'delattr', 'super', 'property', 'staticmethod', 'classmethod', 'sorted', 'reversed',
      'min', 'max', 'sum', 'abs', 'round', 'any', 'all', 'next', 'iter', 'repr', 'format', 'id', 'hash', 'dir', 'vars',
    ]),
  },
  { kind: 'number', pattern: sticky(/\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d+)?j?)\b/) },
];

const PERL_RULES: readonly Rule[] = [
  { kind: 'type', lineStart: true, pattern: sticky(/#![^\n]*/) },
  { kind: 'comment', lineStart: true, pattern: sticky(/=[A-Za-z]\w*[\s\S]*?(?:\n=cut\b[^\n]*|$)/) },
  { kind: 'comment', prev: isNotWord, pattern: sticky(/#[^\n]*/) },
  {
    kind: 'string',
    pattern: sticky(
      /\b(?:m|qr)\s*\/(?:\\[\s\S]|[^/\\\n])*\/[msixpodualngc]*|\bs\s*\/(?:\\[\s\S]|[^/\\\n])*\/(?:\\[\s\S]|[^/\\\n])*\/[msixpodualngcer]*|\b(?:tr|y)\s*\/(?:\\[\s\S]|[^/\\\n])*\/(?:\\[\s\S]|[^/\\\n])*\/[cdsr]*/,
    ),
  },
  {
    kind: 'string',
    pattern: sticky(/\b(?:q|qq|qw|qx)\s*(?:\((?:\\[\s\S]|[^)\\])*\)|\{(?:\\[\s\S]|[^}\\])*\}|\[(?:\\[\s\S]|[^\]\\])*\]|\/(?:\\[\s\S]|[^/\\])*\/)/),
  },
  { kind: 'string', prev: (ch) => /[~(,[=!]/.test(ch), pattern: sticky(/[ \t]*\/(?:\\[\s\S]|[^/\\\n])+\/[msixpodualngc]*/) },
  { kind: 'string', pattern: sticky(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/) },
  { kind: 'variable', pattern: sticky(/\$#[A-Za-z_]\w*|[$@%](?:\{[A-Za-z_]\w*\}|[A-Za-z_]\w*|[0-9]+|[_!@?$&`'+./\\,;=#~^:-])/) },
  {
    pattern: sticky(/\b(sub|package)([ \t]+)([A-Za-z_][\w:]*)/),
    emit: (m, offset, out) => {
      out.push({ kind: 'keyword', start: offset, end: offset + m[1].length });
      const nameStart = offset + m[1].length + m[2].length;
      out.push({ kind: m[1] === 'package' ? 'type' : 'command', start: nameStart, end: nameStart + m[3].length });
    },
  },
  {
    kind: 'keyword',
    pattern: words([
      'use', 'no', 'package', 'require', 'sub', 'my', 'our', 'local', 'state', 'if', 'elsif', 'else', 'unless',
      'while', 'until', 'for', 'foreach', 'given', 'when', 'default', 'next', 'last', 'redo', 'return', 'goto',
      'eval', 'do', 'BEGIN', 'END', 'CHECK', 'INIT', 'UNITCHECK', 'and', 'or', 'not', 'xor',
    ]),
  },
  {
    kind: 'command',
    pattern: words([
      'print', 'say', 'printf', 'sprintf', 'open', 'close', 'binmode', 'read', 'readline', 'chomp', 'chop', 'split',
      'join', 'grep', 'map', 'sort', 'reverse', 'push', 'pop', 'shift', 'unshift', 'splice', 'keys', 'values',
      'each', 'exists', 'delete', 'defined', 'undef', 'ref', 'bless', 'die', 'warn', 'croak', 'carp', 'system',
      'exec', 'qx', 'length', 'substr', 'index', 'rindex', 'lc', 'uc', 'scalar', 'wantarray', 'strict', 'warnings', 'utf8',
    ]),
  },
  { kind: 'operator', pattern: sticky(/=~|!~|->|=>|<=>|\.\.\.?|\b(?:eq|ne|lt|gt|le|ge|cmp)\b/) },
  { kind: 'number', pattern: NUMBER_COMMON },
];

const JSON_RULES: readonly Rule[] = [
  { kind: 'comment', pattern: sticky(/\/\/[^\n]*|\/\*[\s\S]*?\*\//) },
  {
    pattern: sticky(/("(?:\\[\s\S]|[^"\\\n])*")([ \t]*:)/),
    emit: (m, offset, out) => out.push({ kind: 'variable', start: offset, end: offset + m[1].length }),
  },
  { kind: 'string', pattern: DQ_STRING },
  { kind: 'keyword', pattern: words(['true', 'false', 'null']) },
  { kind: 'number', pattern: sticky(/-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/) },
];

const YAML_RULES: readonly Rule[] = [
  { kind: 'type', lineStart: true, pattern: sticky(/(?:---|\.\.\.)(?=\s|$)/) },
  { kind: 'comment', prev: isSpaceOrDelim, pattern: sticky(/#[^\n]*/) },
  {
    lineStart: true,
    pattern: sticky(/([ \t]*(?:-[ \t]+)?)([A-Za-z0-9_.-]+|"(?:\\.|[^"\\\n])*"|'(?:''|[^'\n])*')([ \t]*:(?=\s|$))/),
    emit: (m, offset, out) => {
      const keyStart = offset + m[1].length;
      out.push({ kind: 'variable', start: keyStart, end: keyStart + m[2].length });
    },
  },
  { kind: 'string', pattern: DQ_MULTILINE },
  { kind: 'string', pattern: SQ_RAW_MULTILINE },
  { kind: 'operator', prev: isSpaceOrDelim, pattern: sticky(/[&*][A-Za-z0-9_.-]+|![^\s]+/) },
  { kind: 'keyword', pattern: words(['true', 'false', 'null', 'yes', 'no', 'on', 'off'], true) },
  { kind: 'number', pattern: sticky(/-?\b(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/) },
];

const INI_RULES: readonly Rule[] = [
  { kind: 'comment', lineStart: true, pattern: sticky(/[ \t]*[#;][^\n]*/) },
  { kind: 'comment', prev: (ch) => /[ \t]/.test(ch), pattern: sticky(/[#;][^\n]*/) },
  { kind: 'keyword', lineStart: true, pattern: sticky(/[ \t]*\[[^\]\n]+\]/) },
  {
    lineStart: true,
    pattern: sticky(/([ \t]*)([A-Za-z0-9_.-]+)([ \t]*[=:])/),
    emit: (m, offset, out) => {
      const keyStart = offset + m[1].length;
      out.push({ kind: 'variable', start: keyStart, end: keyStart + m[2].length });
    },
  },
  { kind: 'string', pattern: DQ_STRING },
  { kind: 'string', pattern: SQ_STRING },
  { kind: 'type', pattern: words(['true', 'false', 'yes', 'no', 'on', 'off'], true) },
  { kind: 'number', pattern: sticky(/-?\b(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?)\b/) },
];

const SQL_RULES: readonly Rule[] = [
  { kind: 'comment', pattern: sticky(/--[^\n]*|\/\*[\s\S]*?\*\//) },
  { kind: 'string', pattern: SQ_RAW_MULTILINE },
  { kind: 'variable', pattern: DQ_STRING },
  {
    kind: 'keyword',
    pattern: words([
      'select', 'from', 'where', 'join', 'inner', 'left', 'right', 'full', 'outer', 'cross', 'on', 'using',
      'group', 'by', 'order', 'asc', 'desc', 'nulls', 'first', 'last', 'having', 'limit', 'offset', 'insert',
      'into', 'values', 'update', 'set', 'delete', 'returning', 'create', 'alter', 'drop', 'truncate', 'table',
      'view', 'index', 'unique', 'schema', 'database', 'trigger', 'procedure', 'function', 'primary', 'foreign',
      'key', 'references', 'constraint', 'check', 'default', 'not', 'null', 'and', 'or', 'in', 'exists', 'between',
      'like', 'ilike', 'is', 'as', 'distinct', 'union', 'all', 'intersect', 'except', 'case', 'when', 'then',
      'else', 'end', 'with', 'recursive', 'over', 'partition', 'begin', 'commit', 'rollback', 'transaction',
      'grant', 'revoke', 'if', 'replace', 'conflict', 'do', 'nothing', 'true', 'false',
    ], true),
  },
  {
    kind: 'type',
    pattern: words([
      'int', 'integer', 'smallint', 'bigint', 'serial', 'bigserial', 'real', 'float', 'double', 'precision',
      'numeric', 'decimal', 'char', 'varchar', 'text', 'boolean', 'bool', 'date', 'time', 'timestamp',
      'timestamptz', 'interval', 'uuid', 'json', 'jsonb', 'blob', 'bytea', 'count', 'sum', 'avg', 'min', 'max',
      'coalesce', 'nullif', 'cast', 'now', 'lower', 'upper', 'row_number', 'rank',
    ], true),
  },
  { kind: 'number', pattern: NUMBER_COMMON },
];

const XML_ATTR_RE = /([A-Za-z_:][\w:.-]*)(\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;

const XML_RULES: readonly Rule[] = [
  { kind: 'comment', pattern: sticky(/<!--[\s\S]*?-->/) },
  { kind: 'string', pattern: sticky(/<!\[CDATA\[[\s\S]*?\]\]>/) },
  { kind: 'type', pattern: sticky(/<!DOCTYPE[^>]*>|<\?[\s\S]*?\?>/i) },
  {
    pattern: sticky(/(<\/?[A-Za-z_:][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)(\/?>)/),
    emit: (m, offset, out) => {
      const attrs = m[2];
      if (!attrs) {
        out.push({ kind: 'keyword', start: offset, end: offset + m[0].length });
        return;
      }
      out.push({ kind: 'keyword', start: offset, end: offset + m[1].length });
      const attrBase = offset + m[1].length;
      XML_ATTR_RE.lastIndex = 0;
      for (let am = XML_ATTR_RE.exec(attrs); am; am = XML_ATTR_RE.exec(attrs)) {
        const nameStart = attrBase + am.index;
        out.push({ kind: 'variable', start: nameStart, end: nameStart + am[1].length });
        if (am[2]) {
          const eqIdx = am[2].indexOf('=');
          let valRel = eqIdx + 1;
          while (valRel < am[2].length && /\s/.test(am[2][valRel])) valRel++;
          const valStart = nameStart + am[1].length + valRel;
          out.push({ kind: 'string', start: valStart, end: nameStart + am[0].length });
        }
      }
      const closeStart = attrBase + attrs.length;
      out.push({ kind: 'keyword', start: closeStart, end: closeStart + m[3].length });
    },
  },
  { kind: 'number', pattern: sticky(/&(?:#\d+|#x[0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]+);/) },
];

const GRAMMARS: Record<Exclude<CodeLanguageId, 'plaintext'>, readonly Rule[]> = {
  bash: BASH_RULES,
  batch: BATCH_RULES,
  powershell: POWERSHELL_RULES,
  cisco: CISCO_RULES,
  python: PYTHON_RULES,
  perl: PERL_RULES,
  json: JSON_RULES,
  yaml: YAML_RULES,
  ini: INI_RULES,
  sql: SQL_RULES,
  xml: XML_RULES,
};

/** Tokenizes plain text for `language` (raw tag or canonical ID); returns `[]` for `'plaintext'` or unknown languages. */
export function tokenizeCode(language: string | null | undefined, code: string): CodeToken[] {
  const id = normalizeCodeLanguage(language);
  if (!id || id === 'plaintext' || !code) return [];
  const rules = GRAMMARS[id];
  const limit = Math.min(code.length, MAX_HIGHLIGHT_CHARS);
  const out: CodeToken[] = [];
  let i = 0;
  while (i < limit) {
    const atLineStart = i === 0 || code.charCodeAt(i - 1) === 10;
    const prevChar = i === 0 ? '\n' : code[i - 1];
    let matched = false;
    for (const rule of rules) {
      if (rule.lineStart && !atLineStart) continue;
      if (rule.prev && !rule.prev(prevChar)) continue;
      rule.pattern.lastIndex = i;
      const m = rule.pattern.exec(code);
      if (!m || m[0].length === 0) continue;
      const end = Math.min(i + m[0].length, limit);
      if (rule.emit) rule.emit(m, i, out);
      else if (rule.kind) out.push({ kind: rule.kind, start: i, end });
      i = end;
      matched = true;
      break;
    }
    if (!matched) i++;
  }
  return out;
}
