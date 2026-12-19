// 사진 자르기 계산. 화면 좌표(px)와 사진 좌표(원본 픽셀) 사이를 오간다.
// 보기 상태 { z, x, y }: z=1 이면 사진이 틀을 꼭 덮는 크기, x·y 는 사진 중심이 틀 중심에서 벗어난 거리(화면 px).
import { fitSize } from '../ui/image.js';

export const RATIOS = [
  { id: 'orig', label: '원본' },
  { id: '1:1', label: '1:1', r: 1 },
  { id: '4:5', label: '4:5', r: 4 / 5 },
  { id: '3:4', label: '3:4', r: 3 / 4 },
  { id: '16:9', label: '16:9', r: 16 / 9 },
];
export const MAX_ZOOM = 5;

// 가로 ÷ 세로
export function ratioOf(id, iw, ih) {
  return RATIOS.find(r => r.id === id)?.r ?? iw / ih;
}

// boxW × boxH 안에 들어가는 가장 큰 틀
export function frameFor(ratio, boxW, boxH) {
  const w = Math.min(boxW, boxH * ratio);
  return { w: Math.round(w), h: Math.round(w / ratio) };
}

const baseScale = (iw, ih, fw, fh) => Math.max(fw / iw, fh / ih);

export function clampView({ iw, ih, fw, fh, z, x, y }) {
  const zz = Math.min(MAX_ZOOM, Math.max(1, z || 1));
  const s = baseScale(iw, ih, fw, fh) * zz;
  const mx = Math.max(0, (iw * s - fw) / 2);
  const my = Math.max(0, (ih * s - fh) / 2);
  const c = (v, m) => Math.round(Math.min(m, Math.max(-m, v || 0)) * 1000) / 1000 || 0;
  return { z: zz, x: c(x, mx), y: c(y, my) };
}

// 원본에서 잘라 낼 부분(픽셀)
export function sourceRect(view) {
  const { iw, ih, fw, fh } = view;
  const { z, x, y } = clampView(view);
  const s = baseScale(iw, ih, fw, fh) * z;
  const sw = Math.min(iw, fw / s);
  const sh = Math.min(ih, fh / s);
  const cx = iw / 2 - x / s;
  const cy = ih / 2 - y / s;
  const sx = Math.min(iw - sw, Math.max(0, cx - sw / 2));
  const sy = Math.min(ih - sh, Math.max(0, cy - sh / 2));
  return { sx: Math.round(sx), sy: Math.round(sy), sw: Math.round(sw), sh: Math.round(sh) };
}

export function outputSize({ sw, sh }) {
  return fitSize(sw, sh);
}
