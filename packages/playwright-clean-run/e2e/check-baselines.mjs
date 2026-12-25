/**
 * Judges the baselines a run left behind: exactly the expected files with exactly the expected text, and no secret in any of them.
 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * Judge every baseline of the spec files of a folder
 *
 * @param {string} folder folder of the spec files
 * @param {{files: Record<string, string>, secrets: string[]}} expectation text of each file by its path in the folder with `/`, and what only the pages may hold
 * @returns {string[]} failures, which name a secret by its position, as they are printed
 */
export function checkBaselines(folder, {files, secrets}) {
  const written = Object.fromEntries(fs.readdirSync(folder)
    .filter(name => name.endsWith('-clean-run'))
    .flatMap(name => fs.readdirSync(path.join(folder, name)).map(file => [`${name}/${file}`, fs.readFileSync(path.join(folder, name, file), 'utf8')])));
  return [
    ...Object.keys(files).filter(file => !(file in written)).map(file => `${file} is missing`),
    ...Object.keys(written).filter(file => !(file in files)).map(file => `${file} has to be missing`),
    ...Object.entries(files).filter(([file, text]) => file in written && written[file] !== text).map(([file]) => `${file} has another text than expected`),
    ...Object.entries(written).flatMap(([file, text]) => secrets.flatMap((secret, index) => text.includes(secret) || file.includes(secret) ? [`${file} holds secret ${index + 1}`] : [])),
  ];
}
