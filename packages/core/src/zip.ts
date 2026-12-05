import { SldParseError } from './serialization/validate';

/**
 * A minimal, dependency-free ZIP writer and reader for text files: enough to
 * ship a composite together with its diagrams as one download
 * ({@link bundleComposite}) and to read such an archive back.
 *
 * Entries are deflated with the platform's `CompressionStream('deflate-raw')`
 * (every current browser, Node ≥ 20) and stored as they are where it's
 * missing. Names are UTF-8. No ZIP64, so at most 65,535 entries and 4 GiB,
 * far beyond a diagram library.
 */

/** One text file in an archive; `path` uses `/` separators (e.g. `grid/diagrams/alpha.json`). */
export interface ZipEntry {
  path: string;
  text: string;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
/** General-purpose flag bit 11: names are UTF-8. */
const UTF8 = 0x0800;
const STORED = 0;
const DEFLATED = 8;
const MAX_ENTRIES = 0xffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Run bytes through a (de)compression stream. */
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // Not awaited before reading: a large input would wait on backpressure forever.
  const written = writer.write(bytes as Uint8Array<ArrayBuffer>).then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  await written;
  return concat(chunks);
}

const canDeflate = () => typeof CompressionStream !== 'undefined';

/** MS-DOS time and date fields for `date` (local time, 2-second resolution). */
function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

export interface ZipOptions {
  /** Deflate entries (default `true`); stored anyway where `CompressionStream` is missing. */
  compress?: boolean;
  /** The entries' modification time (default: now). */
  date?: Date;
}

/** Pack text files into a ZIP archive. Paths must be unique. */
export async function zipFiles(entries: readonly ZipEntry[], options: ZipOptions = {}): Promise<Uint8Array> {
  if (entries.length > MAX_ENTRIES) throw new RangeError(`A zip holds at most ${MAX_ENTRIES} files`);
  const deflate = (options.compress ?? true) && canDeflate();
  const { time, date } = dosDateTime(options.date ?? new Date());
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.path);
    const raw = encoder.encode(entry.text);
    const crc = crc32(raw);
    let data: Uint8Array = raw;
    let method = STORED;
    if (deflate) {
      const packed = await pipe(raw, new CompressionStream('deflate-raw'));
      if (packed.length < raw.length) {
        data = packed;
        method = DEFLATED;
      }
    }

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, LOCAL, true);
    local.setUint16(4, 20, true); // version needed: 2.0
    local.setUint16(6, UTF8, true);
    local.setUint16(8, method, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true); // extra field length
    parts.push(new Uint8Array(local.buffer), name, data);

    const head = new DataView(new ArrayBuffer(46));
    head.setUint32(0, CENTRAL, true);
    head.setUint16(4, 20, true); // version made by
    head.setUint16(6, 20, true); // version needed
    head.setUint16(8, UTF8, true);
    head.setUint16(10, method, true);
    head.setUint16(12, time, true);
    head.setUint16(14, date, true);
    head.setUint32(16, crc, true);
    head.setUint32(20, data.length, true);
    head.setUint32(24, raw.length, true);
    head.setUint16(28, name.length, true);
    // 30 extra, 32 comment, 34 disk, 36 internal attrs, 38 external attrs: all zero.
    head.setUint32(42, offset, true);
    central.push(new Uint8Array(head.buffer), name);

    offset += 30 + name.length + data.length;
  }

  const directory = concat(central);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directory.length, true);
  end.setUint32(16, offset, true);
  return concat([...parts, directory, new Uint8Array(end.buffer)]);
}

/**
 * Read every file of a ZIP archive as UTF-8 text, in archive order. Folder
 * entries are left out. Throws `SldParseError` (English, user-presentable)
 * for anything that isn't a readable ZIP: a stored or deflated entry is all
 * it reads, and each entry's checksum is verified.
 */
export async function unzipFiles(bytes: Uint8Array): Promise<ZipEntry[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record sits in the last 22 bytes, plus a comment of up to 64 KiB.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new SldParseError('Not a zip file');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const out: ZipEntry[] = [];

  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL) {
      throw new SldParseError('The zip file is damaged (bad central directory)');
    }
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const localAt = view.getUint32(at + 42, true);
    const path = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (path.endsWith('/')) continue;

    if (localAt + 30 > bytes.length || view.getUint32(localAt, true) !== LOCAL) {
      throw new SldParseError(`The zip file is damaged (${path})`);
    }
    const start = localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true);
    const data = bytes.subarray(start, start + size);
    let raw: Uint8Array;
    if (method === STORED) raw = data;
    else if (method === DEFLATED) {
      if (typeof DecompressionStream === 'undefined') {
        throw new SldParseError('This environment cannot read compressed zip files');
      }
      try {
        raw = await pipe(data, new DecompressionStream('deflate-raw'));
      } catch {
        throw new SldParseError(`The zip file is damaged (${path})`);
      }
    } else throw new SldParseError(`Unsupported zip compression in ${path}`);
    if (crc32(raw) !== crc) throw new SldParseError(`The zip file is damaged (${path})`);
    out.push({ path, text: decoder.decode(raw) });
  }
  return out;
}
