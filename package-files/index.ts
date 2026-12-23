import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** One built file, in the form admin-ui-surface's `PageFile` has. */
export interface PageFile {
  readonly contentType: string;
  readonly body: Uint8Array;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
};

/**
 * The page's built files, by their path below `/admin/`, as
 * admin-ui-surface's `files` option takes them. Reads them from this
 * package each time it is called.
 */
export function readPageFiles(): Record<string, PageFile> {
  const folder = fileURLToPath(new URL('./page/', import.meta.url));
  const files: Record<string, PageFile> = {};
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const contentType = CONTENT_TYPES[extname(entry.name)];
    if (contentType === undefined) {
      throw new Error(`No content type is known for ${entry.name}`);
    }
    files[file.slice(folder.length).split(sep).join('/')] = {
      contentType,
      body: readFileSync(file),
    };
  }
  return files;
}
