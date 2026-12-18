import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  InMemoryMemoryStore,
  type MemoryDeleteOptions,
  type MemoryRecord,
  type MemoryStoreMutationOptions,
} from '@future-agi/omega-memory';

/**
 * Windows-safe disk-backed Omega MemoryStore.
 * Avoids FileMemoryStore's POSIX symlink lock (which throws EPERM on Windows without admin/dev mode)
 * by extending InMemoryMemoryStore and persisting records via atomic write+rename.
 */
export class DiskBackedMemoryStore extends InMemoryMemoryStore {
  private readonly filePath: string;
  private initialized = false;

  constructor(filePath: string) {
    super();
    this.filePath = filePath;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.initialized) {
      return;
    }
    this.initialized = true;
    if (!existsSync(this.filePath)) {
      return;
    }
    const raw = readFileSync(this.filePath, 'utf8');
    if (!raw.trim()) {
      return;
    }
    const records = JSON.parse(raw) as MemoryRecord[];
    for (const rec of records) {
      const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = rec;
      await super.put(rest);
    }
  }

  private async persist(): Promise<void> {
    const dir = path.dirname(this.filePath);
    mkdirSync(dir, { recursive: true });
    const records = await super.list();
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(records, null, 2), 'utf8');
    await fs.rename(tmpPath, this.filePath);
  }

  override async list(
    ...args: Parameters<InMemoryMemoryStore['list']>
  ): Promise<MemoryRecord[]> {
    await this.ensureLoaded();
    return super.list(...args);
  }

  override async search(
    ...args: Parameters<InMemoryMemoryStore['search']>
  ): ReturnType<InMemoryMemoryStore['search']> {
    await this.ensureLoaded();
    return super.search(...args);
  }

  override async put(
    record: Omit<MemoryRecord, 'id' | 'createdAt' | 'updatedAt'>,
    opts?: MemoryStoreMutationOptions,
  ): Promise<MemoryRecord> {
    await this.ensureLoaded();
    const saved = await super.put(record, opts);
    await this.persist();
    return saved;
  }

  override async delete(id: string, opts?: MemoryDeleteOptions): Promise<boolean> {
    await this.ensureLoaded();
    const removed = await super.delete(id, opts);
    if (removed) {
      await this.persist();
    }
    return removed;
  }
}
