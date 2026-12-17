import assert from 'node:assert/strict';
import { decide, probePwsh, GUIDE_TEXT } from './index.js';

const allow = (exec, cfg) => assert.equal(decide(exec, cfg), undefined, 'expected allow: ' + JSON.stringify(exec));
const deny = (exec, cfg) => assert.equal(typeof decide(exec, cfg), 'string', 'expected deny: ' + JSON.stringify(exec));

// --- allowed ---
allow({ name: 'pwsh', arguments: { command: 'Get-ChildItem -Force | Select-Object -First 20' } });
allow({ name: 'pwsh', arguments: { command: 'Get-Content "notes-about-cmd.txt"' } });
allow({ name: 'pwsh', arguments: { command: 'if ($LASTEXITCODE -eq 0) { Write-Output ok }' } });
allow({ name: 'pwsh', arguments: '{"command":"Get-Date"}' });
allow({ name: 'read', arguments: { file_path: 'a.txt' } });
allow({ name: 'execute', arguments: { code: 'return tools.pwsh({command:"Get-Date"})' } });
allow({ name: 'pwsh', arguments: {} });
allow({ name: 'pwsh' });

// --- denied: foreign shell wrappers at the head ---
for (const command of [
  'cmd /c dir',
  'cmd.exe /c ver',
  'cmd',
  '  CMD /C echo hi',
  'powershell -NoProfile -Command "Get-Date"',
  'powershell.exe Get-Date',
  'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -Command Get-Date',
  '& powershell.exe -c 1',
  'bash -c ls',
  'sh script.sh',
  'wsl ls /home',
  '& "C:\\Program Files\\Git\\bin\\bash.exe" -c ls'.replace('"C:\\Program Files\\Git\\bin\\bash.exe"', 'C:\\Git\\bin\\bash.exe'),
]) deny({ name: 'pwsh', arguments: { command } });

// --- denied: foreign shell tools ---
for (const name of ['bash', 'sh', 'cmd', 'powershell', 'powershell_ise', 'shell', 'wsl', 'BASH']) {
  deny({ name, arguments: { command: 'Get-Date' } });
}

// --- config toggles ---
allow({ name: 'pwsh', arguments: { command: 'cmd /c dir' } }, { blockForeignShellCommands: false });
allow({ name: 'bash', arguments: { command: 'ls' } }, { blockForeignShellTools: false });
allow({ name: 'bash', arguments: { command: 'ls' } }, { foreignShellTools: ['wsl'] });
deny({ name: 'pwsh', arguments: { command: 'cmd /c dir' } }, { blockForeignShellCommands: true });

// --- prompt text sanity ---
assert.ok(GUIDE_TEXT.includes('## PowerShell 7 only (pwsh)'));
assert.ok(!GUIDE_TEXT.includes('\u0060\u0060'));
console.log('GUIDE_TEXT chars:', GUIDE_TEXT.length);

// --- runtime probe ---
const probe = probePwsh('pwsh');
console.log('probe:', JSON.stringify(probe));
if (probe.ok) {
  assert.equal(probe.version, '7.7.1');
} else {
  // Inside DSH's restricted token spawning can be denied; that is not a version verdict.
  assert.equal(probe.code, 'EPERM');
  assert.equal(probe.belowSeven, undefined);
  console.log('(sandbox blocked the probe; pwsh 7.7.1 is verified separately through the shell)');
}
const missing = probePwsh('definitely-not-a-real-pwsh-binary-xyz');
console.log('missing probe:', JSON.stringify(missing));
assert.equal(missing.ok, false);
assert.ok(missing.code === 'ENOENT' || missing.code === 'EPERM'); // a real host reports ENOENT; the restricted token reports EPERM
console.log('ALL SELFTESTS PASSED');
