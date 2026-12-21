// 사진 줄이기·자르기. 캔버스로 다시 그려 저장하면 위치정보(GPS)를 포함한 EXIF 가 모두 빠진다.
export const MAX_PHOTOS = 4;
export const MAX_SIDE = 1280;
export const QUALITY = 0.8;

export function fitSize(w, h, max = MAX_SIDE) {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

// rect: 원본에서 잘라 낼 부분 { sx, sy, sw, sh } (사진 맞추기 결과). 없으면 사진 전체.
export async function prepare(file, rect = null, max = MAX_SIDE) {
  // 회전 정보가 있는 사진도 바르게 세워서 읽는다(<img> 와 같은 방향).
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const r = rect || { sx: 0, sy: 0, sw: bmp.width, sh: bmp.height };
  const { w, h } = fitSize(r.sw, r.sh, max);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h);
  bmp.close?.();
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('사진을 처리하지 못했어요'))), 'image/jpeg', QUALITY));
}

// ── 고효율(HEIC/HEIF) 사진: 갤럭시 '고효율 사진' 등. 크롬은 직접 못 열어서 일반 사진(JPG)으로 바꿔 준다.
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']);
export async function isHeic(file) {
  const b = new Uint8Array(await file.slice(4, 12).arrayBuffer());
  if (b.length < 8) return false;
  const s = String.fromCharCode(...b);
  return s.startsWith('ftyp') && HEIC_BRANDS.has(s.slice(4));
}

const canDecode = file => createImageBitmap(file).then(b => { b.close?.(); return true; }, () => false);

// 브라우저가 열 수 있는 사진으로: 보통 사진은 그대로, 못 여는 HEIC 만 바꾼다(변환기는 이때 처음 내려받음).
// onConvert: 바꾸기 시작할 때 한 번(몇 초 걸리니 안내용)
export async function readable(file, onConvert) {
  if (!(await isHeic(file))) return file;
  if (typeof createImageBitmap === 'function' && await canDecode(file)) return file;   // 아이폰 사파리는 직접 연다
  onConvert?.();
  try {
    const { heicTo } = await import('../../vendor/heic-to.js');
    const blob = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });
    return new File([blob], `${(file.name || 'photo').replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' });
  } catch {
    throw new Error('이 사진은 열 수 없어요');
  }
}
