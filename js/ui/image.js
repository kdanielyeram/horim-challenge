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
