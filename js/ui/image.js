// 사진 줄이기. 캔버스로 다시 그려 저장하면 위치정보(GPS)를 포함한 EXIF 가 모두 빠진다.
export const MAX_PHOTOS = 4;
export const MAX_SIDE = 1280;
export const QUALITY = 0.8;

export function fitSize(w, h, max = MAX_SIDE) {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

export async function prepare(file) {
  // 회전 정보가 있는 사진도 바르게 세워서 읽는다.
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const { w, h } = fitSize(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('사진을 처리하지 못했어요'))), 'image/jpeg', QUALITY));
}
