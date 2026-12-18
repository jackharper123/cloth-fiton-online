import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const files = [
  ...new Set(
    execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      encoding: 'utf8',
    })
      .split('\0')
      .filter(Boolean),
  ),
];
const problems = [];
const privatePath =
  /(^|\/)(?:node_modules|dist|\.cache|\.private-assets|\.codex-attachments)(\/|$)|(^|\/)\.env(?:\.|$)|\.(?:pem|key|p12|pfx)$/i;
const secret =
  /(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16})|^-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/m;
for (const name of files) {
  if (privatePath.test(name) && !name.endsWith('.env.example'))
    problems.push('Private or generated file in publication set: ' + name);
  if (!fs.existsSync(name)) continue;
  if (fs.statSync(name).size > 95 * 1024 * 1024)
    problems.push('File exceeds the repository size budget: ' + name);
  if (
    (/\.(?:[cm]?[jt]sx?|json|ya?ml|md|txt|html|css|svg|toml|ini|env)$/i.test(name) ||
      /(^|\/)\.env\./.test(name)) &&
    secret.test(fs.readFileSync(name, 'utf8'))
  )
    problems.push('Possible credential in ' + name);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else console.log('Publication checks passed for ' + files.length + ' files.');
