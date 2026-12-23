// Writes a plain .zip, piece by piece so the window stays quick.
import {createWriteStream, statSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {crc32, deflateRaw} from 'node:zlib';

const deflate = promisify(deflateRaw) as (b: Buffer) => Promise<Buffer>;
const TOO_BIG = 2_000_000_000;

export async function writeZip(target: string, root: string, folder: string, files: string[]): Promise<number> {
  const out = createWriteStream(target);
  const failed = new Promise<never>((_, no) => out.once('error', no));
  failed.catch(() => undefined);
  let at = 0;
  let count = 0;
  const put = async (b: Buffer) => {
    at += b.length;
    if (at > TOO_BIG) throw new Error('The project is over 2 GB');
    if (!out.write(b)) await Promise.race([new Promise(ok => out.once('drain', ok)), failed]);
  };
  const list: Buffer[] = [];
  try {
    for (const path of files) {
      let data: Buffer;
      let when: Date;
      try {
        when = statSync(join(root, path)).mtime;
        data = await readFile(join(root, path));
      } catch {
        continue; // gone since the list was made
      }
      const packed = await deflate(data);
      const name = Buffer.from(`${folder}/${path}`, 'utf8');
      const year = Math.min(Math.max(when.getFullYear(), 1980), 2107);
      const head = Buffer.alloc(26);
      head.writeUInt16LE(20, 0);
      head.writeUInt16LE(0x800, 2); // names are UTF-8
      head.writeUInt16LE(8, 4);
      head.writeUInt16LE((when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1), 6);
      head.writeUInt16LE(((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(), 8);
      head.writeUInt32LE(crc32(data), 10);
      head.writeUInt32LE(packed.length, 14);
      head.writeUInt32LE(data.length, 18);
      head.writeUInt16LE(name.length, 22);
      const place = Buffer.alloc(14);
      place.writeUInt32LE(at, 10);
      list.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, place, name]));
      await put(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), head, name, packed]));
      count++;
    }
    if (count > 65_000) throw new Error('The project has too many files for one zip');
    const start = at;
    const index = Buffer.concat(list);
    const end = Buffer.alloc(22);
    end.write('PK\x05\x06', 0, 'latin1');
    end.writeUInt16LE(count, 8);
    end.writeUInt16LE(count, 10);
    end.writeUInt32LE(index.length, 12);
    end.writeUInt32LE(start, 16);
    await put(index);
    await put(end);
    await Promise.race([new Promise<void>(ok => out.end(ok)), failed]);
    return count;
  } catch (e) {
    out.destroy();
    throw e;
  }
}
