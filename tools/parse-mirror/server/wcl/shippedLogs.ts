// The guild's own raids, shipped with each version in data/guild-logs (one .pack per log, made by
// scripts/prefetch-guild-logs.ts): the Warcraft Logs answers behind the raid pages, so nobody's key is spent on them
// after an update, a new install or a restart of the hosted site, whose cache starts empty.
//
// A pack is a 4-byte length, that much JSON (PackIndex), then the gzipped answers end to end. Only the index is kept in
// memory; an answer is read from its place in the file when asked for.
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const gunzip = promisify(zlib.gunzip);
export const SHIPPED_DIR = path.resolve('data/guild-logs');

interface PackIndex {
  report: string;
  /** Per answer (its name in the disk cache): when it was fetched, and its place after the index. */
  answers: Record<string, [savedAt: number, offset: number, length: number]>;
}

interface Place {
  file: string;
  savedAt: number;
  at: number;
  length: number;
}

export function writePack(file: string, report: string, answers: { name: string; savedAt: number; data: unknown }[]) {
  const index: PackIndex = { report, answers: {} };
  const blobs: Buffer[] = [];
  let offset = 0;
  // In a fixed order, so an unchanged log gives the same file.
  for (const a of [...answers].sort((x, y) => (x.name < y.name ? -1 : 1))) {
    const blob = zlib.gzipSync(JSON.stringify(a.data), { level: 9 });
    index.answers[a.name] = [Math.round(a.savedAt), offset, blob.length];
    blobs.push(blob);
    offset += blob.length;
  }
  const head = Buffer.from(JSON.stringify(index));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(head.length);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([size, head, ...blobs]));
}

/** Where every answer in a folder's packs is. A pack that can't be read is left out: its answers are fetched instead. */
export function readPacks(dir: string): Map<string, Place> {
  const places = new Map<string, Place>();
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.pack')) : [];
  for (const name of files) {
    const file = path.join(dir, name);
    const fd = fs.openSync(file, 'r');
    try {
      const size = Buffer.alloc(4);
      fs.readSync(fd, size, 0, 4, 0);
      const length = size.readUInt32BE();
      if (length > fs.fstatSync(fd).size) throw new Error('cut short');
      const head = Buffer.alloc(length);
      fs.readSync(fd, head, 0, length, 4);
      const index = JSON.parse(head.toString('utf8')) as PackIndex;
      for (const [key, [savedAt, offset, bytes]] of Object.entries(index.answers)) places.set(key, { file, savedAt, at: 4 + length + offset, length: bytes });
    } catch (err) {
      console.warn(`${name} can't be read (${(err as Error).message}): its log is fetched from Warcraft Logs instead.`);
    } finally {
      fs.closeSync(fd);
    }
  }
  return places;
}

export async function readAnswer(place: Place): Promise<{ data: unknown; savedAt: number; size: number } | undefined> {
  try {
    const file = await fs.promises.open(place.file, 'r');
    try {
      const { buffer } = await file.read(Buffer.alloc(place.length), 0, place.length, place.at);
      const text = (await gunzip(buffer)).toString('utf8');
      return { data: JSON.parse(text), savedAt: place.savedAt, size: text.length };
    } finally {
      await file.close();
    }
  } catch {
    // Damaged or gone: fetched instead.
    return undefined;
  }
}

/** The codes of the logs in the folder. */
export const shippedReports = () => (fs.existsSync(SHIPPED_DIR) ? fs.readdirSync(SHIPPED_DIR) : []).filter((f) => f.endsWith('.pack')).map((f) => f.replace('.pack', ''));

let shipped: Map<string, Place> | undefined;
/** An answer from the shipped logs, by its name in the disk cache. */
export async function shippedAnswer(name: string) {
  shipped ??= readPacks(SHIPPED_DIR);
  const place = shipped.get(name);
  return place && readAnswer(place);
}
