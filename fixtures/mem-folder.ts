// An in-memory folder that can be written, for tests of the linked folder (FR-9.3).

import type { WritableFolder } from '@/app/folder-write';

/**
 * An in-memory folder that can be written. Every change is logged in order,
 * and a write can be made to fail when its new copy is closed.
 */
export function memFolder(
  files: Map<string, Uint8Array>,
  options: {
    failOn?: string;
    caseless?: boolean;
    /** Told of every removeEntry before it runs: the path, the options and whether it names a folder. */
    onRemove?: (path: string, recursive: boolean, isDirectory: boolean) => void;
  } = {},
) {
  const log: string[] = [];
  const dirs = new Set<string>();
  // With `caseless`, names are matched the way a disk that ignores case matches them.
  const resolve = (path: string) => {
    if (!options.caseless) return path;
    const lower = path.toLowerCase();
    for (const key of [...files.keys(), ...dirs]) {
      const parts = key.split('/');
      for (let at = parts.length; at > 0; at--) {
        const prefix = parts.slice(0, at).join('/');
        if (prefix.toLowerCase() === lower) return prefix;
      }
    }
    return path;
  };
  const isDir = (path: string) => dirs.has(path) || [...files.keys()].some((name) => name.startsWith(`${path}/`));
  const make = (prefix: string, name: string): WritableFolder => ({
    name,
    async getFileHandle(child, opts) {
      const path = resolve(`${prefix}${child}`);
      if (isDir(path)) throw new DOMException('a folder', 'TypeMismatchError');
      if (!files.has(path)) {
        if (!opts?.create) throw new DOMException('missing', 'NotFoundError');
        files.set(path, new Uint8Array());
        log.push(`create ${path}`);
      }
      return {
        getFile: async () => {
          const data = files.get(path) ?? new Uint8Array();
          return { size: data.length, arrayBuffer: async () => data.slice().buffer };
        },
        createWritable: async () => {
          let next: Uint8Array = new Uint8Array();
          return {
            write: async (data: Uint8Array) => {
              next = data;
            },
            close: async () => {
              if (options.failOn === path) throw new Error('disk full');
              files.set(path, next);
              log.push(`write ${path}`);
            },
            abort: async () => {
              log.push(`abort ${path}`);
            },
          };
        },
      };
    },
    async getDirectoryHandle(child, opts) {
      const path = resolve(`${prefix}${child}`);
      if (!isDir(path)) {
        if (!opts?.create) throw new DOMException('missing', 'NotFoundError');
        dirs.add(path);
      }
      return make(`${path}/`, child);
    },
    async removeEntry(child, opts) {
      const path = `${prefix}${child}`;
      options.onRemove?.(path, Boolean(opts?.recursive), isDir(path));
      if (isDir(path)) {
        // Like the real API: a folder goes only when asked to go with everything in it.
        if (!opts?.recursive) throw new DOMException('not empty', 'InvalidModificationError');
        for (const name of [...files.keys()]) if (name.startsWith(`${path}/`)) files.delete(name);
        for (const dir of [...dirs]) if (dir === path || dir.startsWith(`${path}/`)) dirs.delete(dir);
        log.push(`remove ${path}/`);
        return;
      }
      files.delete(path);
      log.push(`remove ${path}`);
    },
    async *values() {
      const seen = new Map<string, 'file' | 'directory'>();
      for (const path of [...files.keys(), ...dirs]) {
        if (!path.startsWith(prefix)) continue;
        const [first, ...rest] = path.slice(prefix.length).split('/');
        if (first) seen.set(first, rest.length > 0 || dirs.has(`${prefix}${first}`) ? 'directory' : 'file');
      }
      for (const [child, kind] of seen) yield { kind, name: child };
    },
  });
  return { folder: make('', 'job-hunt'), log, files };
}
