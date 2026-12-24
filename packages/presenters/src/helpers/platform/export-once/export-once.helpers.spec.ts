import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  ExportOncePresenter,
} from './export-once.helpers';

class Exporter extends ExportOncePresenter {
  public readonly flushes = vi.fn<() => void>();
  public readonly discards = vi.fn<() => void>();
  public readonly errors: Array<[string, unknown]> = [];

  constructor(private readonly filePath: string) {
    super();
  }

  public async write(): Promise<boolean> {
    return !this.isClosed;
  }

  protected async flush(): Promise<boolean> {
    this.flushes();
    return this.writeFile(this.filePath, 'exported');
  }

  protected discard(): void {
    this.discards();
  }

  protected logError(action: string, error: unknown): void {
    this.errors.push([action, error]);
  }
}

describe('ExportOncePresenter', () => {
  let directory: string;
  let file: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'export-once-'));
    file = path.join(directory, 'export.txt');
  });

  afterEach(() => {
    fs.rmSync(directory, {recursive: true, force: true});
  });

  it('should export once however often it is closed', async () => {
    const exporter = new Exporter(file);

    const results = await Promise.all([exporter.close(), exporter.close()]);

    expect(results).toStrictEqual([true, true]);
    expect(exporter.flushes).toHaveBeenCalledOnce();
    expect(fs.readFileSync(file, 'utf8')).toBe('exported');
  });

  it('should reject writes after close', async () => {
    const exporter = new Exporter(file);

    expect(await exporter.write()).toBe(true);
    await exporter.close();

    expect(await exporter.write()).toBe(false);
  });

  it('should export nothing when deleted before close', async () => {
    const exporter = new Exporter(file);

    expect(await exporter.delete()).toBe(true);
    expect(await exporter.close()).toBe(true);

    expect(exporter.discards).toHaveBeenCalledOnce();
    expect(exporter.flushes).not.toHaveBeenCalled();
    expect(fs.existsSync(file)).toBe(false);
  });

  it('should delete the written file after close', async () => {
    const exporter = new Exporter(file);
    await exporter.close();

    expect(await exporter.delete()).toBe(true);

    expect(fs.existsSync(file)).toBe(false);
  });

  it('should log and resolve false when the file cannot be written', async () => {
    const exporter = new Exporter(path.join(directory, 'missing', 'export.txt'));

    expect(await exporter.close()).toBe(false);
    expect(await exporter.delete()).toBe(true);

    expect(exporter.errors.map(([action]) => action)).toStrictEqual(['could not write the file']);
  });

  it('should log and resolve false when the file cannot be deleted', async () => {
    const exporter = new Exporter(file);
    await exporter.close();
    const removal = vi.spyOn(fs, 'rmSync').mockImplementation(() => {
      throw new Error('busy');
    });

    expect(await exporter.delete()).toBe(false);

    expect(exporter.errors.map(([action]) => action)).toStrictEqual(['could not delete the file']);
    removal.mockRestore();
  });
});
