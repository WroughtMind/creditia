import type { FileBlameResult } from './types.ts';

export interface CacheKeyParts {
  repoRoot: string;
  head: string;
  filePath: string;
  mtimeMs: number;
}

export function makeCacheKey(parts: CacheKeyParts): string {
  return `${parts.repoRoot}\0${parts.head}\0${parts.filePath}\0${Math.trunc(parts.mtimeMs)}`;
}

export class BlameCache {
  private readonly entries = new Map<string, FileBlameResult>();
  private readonly maxEntries: number;

  constructor(maxEntries = 100) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get(parts: CacheKeyParts): FileBlameResult | undefined {
    const key = makeCacheKey(parts);
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    // Refresh recency for LRU eviction
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(parts: CacheKeyParts, value: FileBlameResult): void {
    const key = makeCacheKey(parts);
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) {
        this.entries.delete(oldest);
      }
    }
    this.entries.set(key, value);
  }

  invalidateFile(filePath: string): void {
    for (const key of this.entries.keys()) {
      const segments = key.split('\0');
      if (segments[2] === filePath) {
        this.entries.delete(key);
      }
    }
  }

  invalidateRepo(repoRoot: string): void {
    const prefix = `${repoRoot}\0`;
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
