// Amped Recruiting profile photos: uploaded JPEGs stored in the private Blob store, served by /api/sb?a=photo.
// One photo per user; older versions are deleted after a new upload.
let sdk = null;
export function _setSdk(s) { sdk = s; } // tests
const blob = async () => sdk || (sdk = await import('@vercel/blob'));
const UID = /^[a-z0-9]{6,32}$/;
const prefix = uid => `sb/photos/${uid}/`;

async function list(uid) {
  const { list } = await blob();
  const out = []; let cursor;
  do { const r = await list({ prefix: prefix(uid), cursor, limit: 1000 }); out.push(...r.blobs); cursor = r.hasMore ? r.cursor : undefined; } while (cursor);
  return out.sort((a, b) => b.pathname.localeCompare(a.pathname));
}

// data: base64 JPEG from the browser (already resized). Returns the version number.
export async function savePhoto(uid, data) {
  if (!UID.test(uid)) throw Object.assign(new Error('Bad user.'), { http: 400 });
  const buf = Buffer.from(String(data || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64');
  if (buf.length < 500 || buf[0] !== 0xff || buf[1] !== 0xd8) throw Object.assign(new Error('That file isn’t a photo we can use. Try a JPG or PNG.'), { http: 400 });
  if (buf.length > 3e6) throw Object.assign(new Error('That photo is too big. Try a smaller one.'), { http: 413 });
  const { put, del } = await blob();
  const v = Date.now();
  await put(`${prefix(uid)}${v}.jpg`, buf, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'image/jpeg' });
  const old = (await list(uid)).filter(b => !b.pathname.endsWith(`/${v}.jpg`));
  if (old.length) await del(old.map(b => b.url)).catch(() => {});
  return v;
}

export async function deletePhotos(uid) {
  if (!UID.test(uid)) return;
  const { del } = await blob();
  const all = await list(uid);
  if (all.length) await del(all.map(b => b.url)).catch(() => {});
}

// Newest photo for a user as a Buffer, or null.
export async function readPhoto(uid) {
  if (!UID.test(uid)) return null;
  const [b] = await list(uid);
  if (!b) return null;
  const { get } = await blob();
  const r = await get(b.pathname, { access: 'private' });
  if (!r || (r.statusCode && r.statusCode !== 200) || !r.stream) return null;
  return Buffer.from(await new Response(r.stream).arrayBuffer());
}
