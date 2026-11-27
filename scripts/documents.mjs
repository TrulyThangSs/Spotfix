import { readFile } from 'node:fs/promises';

export const documentNames = ['home', 'reporter', 'forum', 'connections', 'welcome', 'guest'];

export function readDocument(name) {
  if (!documentNames.includes(name)) throw new Error('Unknown page.');
  const file = name === 'home' ? '../dist/index.html' : '../views/' + name + '.html';
  return readFile(new URL(file, import.meta.url), 'utf8');
}
