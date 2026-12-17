/**
 * dsh-pwsh-first - keep every DSH agent on the pwsh tool (PowerShell 7).
 *
 * Effects registered in apply():
 *   1. a compact system-prompt section with pwsh-only rules;
 *   2. a monotonic tool guard that denies foreign shell tools and pwsh
 *      commands whose first word is a foreign-shell wrapper.
 * Nothing is stored, no network is used, and no tool is added.
 */
import { spawnSync } from 'node:child_process';

export const name = 'pwsh-first';
export const inject = ['tools', 'systemPrompt'];

/** Inline-code marker, built at runtime so this file needs no literal backticks. */
const bt = (s) => String.fromCharCode(96) + s + String.fromCharCode(96);

export const GUIDE_TEXT = [
  '## PowerShell 7 only (pwsh)',
  '- Run every shell command in the ' + bt('pwsh') + ' tool with native PowerShell 7 syntax. Never route around it with ' + bt('cmd.exe') + ', ' + bt('powershell.exe') + ' (Windows PowerShell 5.1), ' + bt('bash') + ', or ' + bt('wsl') + '; pwsh commands that begin with one of those are rejected.',
  '- Use Windows paths, ' + bt('$env:NAME') + ', cmdlets (' + bt('Get-ChildItem') + ', ' + bt('Get-Content -Raw') + ', ' + bt('Get-Command') + ', ' + bt('Select-String') + ', ' + bt('Test-Path') + ') and ' + bt('$LASTEXITCODE') + ' for native programs. Prefer cmdlets over ' + bt('where.exe') + ', ' + bt('findstr') + ', ' + bt('grep') + ', or ' + bt('sed') + '.',
  '- Read and search files with ' + bt('read') + ', ' + bt('grep') + ', and ' + bt('glob') + ', not ' + bt('Get-Content') + ' or ' + bt('Select-String') + '.',
  '- Batch related reads into one pwsh call with compact output (' + bt('Select-Object -First 20') + '), and pass ' + bt('workdir') + ' instead of ' + bt('cd') + '. Quote paths containing spaces.',
].join('\n');

const SECTION_NAME = 'pwsh-first:rules';
const SECTION_ORDER = 500;

const DEFAULT_FOREIGN_TOOLS = ['bash', 'sh', 'cmd', 'powershell', 'powershell_ise', 'shell', 'wsl'];

/**
 * Matches commands whose FIRST word is a foreign shell (optionally invoked
 * through the call operator & or a qualified .exe path). Only the command
 * head is inspected, so text such as Get-Content 'notes-about-cmd.txt' is
 * never denied. pwsh itself is deliberately not listed.
 */
const FOREIGN_SHELL_HEAD = /^(?:&\s*)?(?:"?[^"\s]*\\(?:cmd|powershell|bash|wsl|sh)\.exe"?|cmd(?:\.exe)?|powershell(?:_ise)?(?:\.exe)?|(?:ba|z|k|da|fi)?sh(?:\.exe)?|wsl(?:\.exe)?)(?=[\s;&|]|$)/i;

function normalizeConfig(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const tools = Array.isArray(c.foreignShellTools)
    ? c.foreignShellTools.filter((t) => typeof t === 'string' && t.trim() !== '').map((t) => t.trim().toLowerCase())
    : [];
  return {
    guide: c.guide !== false,
    blockForeignShellTools: c.blockForeignShellTools !== false,
    blockForeignShellCommands: c.blockForeignShellCommands !== false,
    checkRuntime: c.checkRuntime !== false,
    foreignShellTools: tools.length > 0 ? tools : DEFAULT_FOREIGN_TOOLS.slice(),
    pwshPath: typeof c.pwshPath === 'string' && c.pwshPath.trim() !== '' ? c.pwshPath.trim() : 'pwsh',
    guideText: typeof c.guideText === 'string' && c.guideText.trim() !== '' ? c.guideText.trim() : GUIDE_TEXT,
    extraText: typeof c.extraText === 'string' ? c.extraText.trim() : '',
  };
}

/** Ask the configured executable for its version. Never throws. */
export function probePwsh(executable) {
  try {
    const result = spawnSync(
      executable,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '$PSVersionTable.PSVersion.ToString()'],
      { encoding: 'utf8', timeout: 8000, windowsHide: true },
    );
    if (result.error) return { ok: false, code: String(result.error.code || ''), reason: String(result.error.code || result.error.message || result.error) };
    if (result.status !== 0) return { ok: false, reason: 'exit code ' + String(result.status) };
    const version = String(result.stdout ?? '').trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop() ?? '';
    const major = Number.parseInt(version, 10);
    if (!Number.isFinite(major)) return { ok: false, reason: 'unreadable version output' };
    if (major < 7) return { ok: false, belowSeven: true, reason: 'found PowerShell ' + version, version };
    return { ok: true, version };
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) };
  }
}

function readCommand(exec) {
  let args = exec?.arguments;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch { return undefined; }
  }
  return args && typeof args === 'object' && typeof args.command === 'string' ? args.command : undefined;
}

/** Returns a denial reason, or undefined to allow. Exported for direct tests. */
export function decide(exec, rawConfig) {
  const cfg = normalizeConfig(rawConfig);
  const toolName = String(exec?.name ?? '');
  if (cfg.blockForeignShellTools && cfg.foreignShellTools.includes(toolName.toLowerCase())) {
    return 'pwsh-first: the "' + toolName + '" shell tool is disabled in this profile. Use the ' + bt('pwsh') + ' tool (PowerShell 7) with native PowerShell syntax instead.';
  }
  if (cfg.blockForeignShellCommands && toolName === 'pwsh') {
    const command = readCommand(exec);
    if (command !== undefined && FOREIGN_SHELL_HEAD.test(command.trimStart())) {
      return 'pwsh-first: pwsh commands must not begin with cmd.exe, powershell.exe (Windows PowerShell 5.1), bash, sh, or wsl. Rewrite the command in native PowerShell 7 syntax and call the pwsh tool again (for example, ' + bt('cmd /c dir') + ' becomes ' + bt('Get-ChildItem') + ').';
    }
  }
  return undefined;
}

export function apply(ctx, config) {
  const cfg = normalizeConfig(config);
  const logger = ctx.logger;

  let probe = null;
  if (cfg.guide && cfg.checkRuntime) {
    probe = probePwsh(cfg.pwshPath);
    if (probe.ok) logger?.info?.('pwsh-first: PowerShell ' + probe.version + ' verified via "' + cfg.pwshPath + '"');
    // Only a definitive answer (missing executable or a version below 7) earns a warning;
    // inconclusive probe failures (for example EPERM inside a restricted token) are logged only.
    else if (probe.code === 'ENOENT' || probe.belowSeven) logger?.warn?.('pwsh-first: PowerShell 7 not verified via "' + cfg.pwshPath + '": ' + probe.reason);
    else logger?.debug?.('pwsh-first: runtime probe inconclusive via "' + cfg.pwshPath + '": ' + probe.reason);
  }

  if (cfg.guide) {
    let text = cfg.guideText;
    if (cfg.extraText) text += '\n\n' + cfg.extraText;
    if (probe && !probe.ok && (probe.code === 'ENOENT' || probe.belowSeven)) {
      text += '\n\n> pwsh-first warning: PowerShell 7 could not be verified at ' + bt(cfg.pwshPath) + ' (' + probe.reason + '). If pwsh fails, report the error to the user instead of falling back to cmd.exe or Windows PowerShell 5.1.';
    }
    ctx.effect(() => ctx.systemPrompt.section({
      name: SECTION_NAME,
      order: SECTION_ORDER,
      text,
      interpolate: false,
    }));
  }

  if ((cfg.blockForeignShellTools || cfg.blockForeignShellCommands) && typeof ctx.tools?.guard === 'function') {
    ctx.effect(() => ctx.tools.guard((exec) => decide(exec, cfg)));
  }
}
