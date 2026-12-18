import fs from 'node:fs';
import path from 'node:path';

const packages = [
  ...Object.keys(JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies),
  'scheduler',
];
let notices =
  'Cloth Fiton Online\n\nOriginal application code\n\n' + fs.readFileSync('LICENSE', 'utf8');
notices +=
  '\n\nThird-party assets and their separate terms\n\n' +
  fs.readFileSync('THIRD_PARTY_NOTICES.md', 'utf8');
for (const name of packages) {
  const directory = path.join('node_modules', name);
  const licenses = fs
    .readdirSync(directory)
    .filter(
      (file) =>
        /^(?:licen[cs]e|ofl)(?:[.-].*)?$/i.test(file) &&
        fs.statSync(path.join(directory, file)).isFile(),
    );
  if (!licenses.length) throw new Error('Missing bundled license for ' + name);
  const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  notices += '\n\n' + name + ' ' + metadata.version + '\n';
  for (const file of licenses)
    notices += '\n' + fs.readFileSync(path.join(directory, file), 'utf8');
}
fs.writeFileSync('public/THIRD_PARTY_LICENSES.txt', notices);
fs.copyFileSync('LICENSE', 'public/LICENSE.txt');
console.log('Prepared application and runtime dependency license notices.');
