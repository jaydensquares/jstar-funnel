// One-time export of everything Amped Recruiting stores under "sb/", for moving to another Blob store.
// Keeps only the newest version of each JSON document (older versions are backups). Output is one or
// more .zip files laid out as amped-export/<pathname> + amped-export/manifest.json, the format the
// receiving side's amped-data.mjs "import" reads. Each part stays under Vercel's response size limit.
import zlib from 'node:zlib';

const CAP = 3.6e6; // compressed bytes per part
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = buf => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(entries) { // [{ name, data: Buffer }]
  const locals = [], centrals = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name), raw = e.data, comp = zlib.deflateRawSync(raw, { level: 9 }), crc = crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(0, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(0, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, comp); centrals.push(ch, name); offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const ctype = p => p.endsWith('.json') ? 'application/json' : p.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream';

// Which files to export: newest version of each versioned JSON doc, plus every other file.
export function pick(blobs) {
  const latest = new Map(), other = [];
  for (const b of blobs) {
    const m = b.pathname.match(/^(.+)\/(\d{10,})\.json$/);
    if (!m) { other.push(b.pathname); continue; }
    const cur = latest.get(m[1]);
    if (!cur || Number(m[2]) > cur.ts) latest.set(m[1], { ts: Number(m[2]), pathname: b.pathname });
  }
  return [...[...latest.values()].map(v => v.pathname), ...other].sort();
}

// Split files into parts by compressed size, then build the requested part.
export async function buildPart(sdk, part = 0) {
  const blobs = []; let cursor;
  do { const r = await sdk.list({ prefix: 'sb/', cursor, limit: 1000 }); blobs.push(...r.blobs); cursor = r.hasMore ? r.cursor : undefined; } while (cursor);
  const paths = pick(blobs);
  const files = [];
  for (const p of paths) {
    const r = await sdk.get(p, { access: 'private' });
    if (!r || !r.stream || (r.statusCode && r.statusCode !== 200)) throw new Error(`could not read ${p}`);
    const data = Buffer.from(await new Response(r.stream).arrayBuffer());
    files.push({ pathname: p, data, csize: zlib.deflateRawSync(data, { level: 9 }).length + 80 + p.length * 2 });
  }
  const parts = [[]]; let size = 0;
  for (const f of files) { if (size + f.csize > CAP && parts.at(-1).length) { parts.push([]); size = 0; } parts.at(-1).push(f); size += f.csize; }
  const mine = parts[part];
  if (!mine) return { parts: parts.length, files: files.length };
  const manifest = mine.map(f => ({ pathname: f.pathname, size: f.data.length, contentType: ctype(f.pathname) }));
  const zipBuf = zip([...mine.map(f => ({ name: `amped-export/${f.pathname}`, data: f.data })), { name: 'amped-export/manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 1)) }]);
  return { parts: parts.length, files: files.length, inPart: mine.length, zip: zipBuf };
}
