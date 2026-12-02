// 📷 BILDET I SJEKKLISTENE (fotomodus og «Ta bilde» i panelet) – BYGGEPLAN 02.12.2026.
// Samme oppskrift som Storm Prosjekter 4.84 (js/sjekklister.js: tegnStempel,
// exifTid, komprimer): mindre bilde (maks 1600 px, JPEG 0.8 – typisk 200–400 kB,
// godt under grensa på 4 MB i /bp/sjekkliste/bilde) og datostempel nede til venstre
// (hvit fet tekst i en svart boks) med tiden bildet ble TATT. Alt skjer på
// telefonen før opplasting. Ren DOM, ingen andre moduler.

export const BILDE_MAKS = 1600, BILDE_KVAL = 0.8;

const to = (n) => String(n).padStart(2, "0");
export const stempelTekst = (d) => to(d.getDate()) + "." + to(d.getMonth() + 1) + "." + d.getFullYear() + " " + to(d.getHours()) + ":" + to(d.getMinutes());

export function tegnStempel(ctx, b, h, dato) {
  if (!(dato instanceof Date) || isNaN(dato)) return;
  const tekst = stempelTekst(dato);
  const fs = Math.round(Math.max(14, Math.min(b, h) * 0.05));
  const pad = Math.round(fs * 0.45), marg = Math.round(Math.min(b, h) * 0.025);
  ctx.save();
  ctx.font = "700 " + fs + "px Arial, Helvetica, sans-serif";
  ctx.textBaseline = "middle";
  const bredde = Math.ceil(ctx.measureText(tekst).width) + pad * 2, hoyde = fs + pad * 2;
  const x = marg, y = h - marg - hoyde;
  ctx.fillStyle = "rgba(22, 24, 28, 0.92)";
  ctx.fillRect(x, y, bredde, hoyde);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(tekst, x + pad, y + hoyde / 2 + fs * 0.04);
  ctx.restore();
}

// Når bildet ble tatt: EXIF DateTimeOriginal (eller DateTime) i en JPEG, ellers null
export async function exifTid(fil) {
  try {
    if (!fil || !/jpe?g/i.test(fil.type || fil.name || "")) return null;
    const v = new DataView(await fil.slice(0, 131072).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o + 4 < v.byteLength) {
      const mk = v.getUint16(o), len = v.getUint16(o + 2);
      if (mk === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {
        const t0 = o + 10, le = v.getUint16(t0) === 0x4949;
        const u16 = (a) => v.getUint16(a, le), u32 = (a) => v.getUint32(a, le);
        const les = (ifd, tag) => { const n = u16(ifd); for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === tag) return e; } return null; };
        const tekstAv = (e) => { const n = u32(e + 4), at = n > 4 ? t0 + u32(e + 8) : e + 8; let s = ""; for (let i = 0; i < Math.min(n, 19); i++) s += String.fromCharCode(v.getUint8(at + i)); return s; };
        const ifd0 = t0 + u32(t0 + 4);
        let dt = "";
        const exifPek = les(ifd0, 0x8769);
        if (exifPek) { const e = les(t0 + u32(exifPek + 8), 0x9003); if (e) dt = tekstAv(e); }
        if (!dt) { const e = les(ifd0, 0x0132); if (e) dt = tekstAv(e); }
        const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/.exec(dt);
        if (!m) return null;
        const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
        return isNaN(d) || d.getFullYear() < 2000 ? null : d;
      }
      if ((mk & 0xFF00) !== 0xFF00) break;
      o += 2 + len;
    }
  } catch (_) {}
  return null;
}

// Tiden bildet ble tatt: EXIF, ellers filens tid, ellers nå
export const bildeTid = async (f) => (await exifTid(f)) || new Date((f && f.lastModified) || Date.now());

// Fra kameraet (video) eller en fil → JPEG-blob med stempel
export async function komprimer(kilde, stempel) {
  let bilde;
  if (typeof HTMLVideoElement !== "undefined" && kilde instanceof HTMLVideoElement) bilde = kilde;
  else {
    try { bilde = await createImageBitmap(kilde, { imageOrientation: "from-image" }); }
    catch (_) { bilde = await new Promise((ok, feil) => { const i = new Image(); i.onload = () => ok(i); i.onerror = feil; i.src = URL.createObjectURL(kilde); }); }
  }
  const b = bilde.videoWidth || bilde.width, h = bilde.videoHeight || bilde.height;
  const s = Math.min(1, BILDE_MAKS / Math.max(b, h));
  const c = document.createElement("canvas"); c.width = Math.round(b * s); c.height = Math.round(h * s);
  c.getContext("2d").drawImage(bilde, 0, 0, c.width, c.height);
  if (stempel) tegnStempel(c.getContext("2d"), c.width, c.height, stempel);
  return new Promise((ok) => c.toBlob(ok, "image/jpeg", BILDE_KVAL));
}
