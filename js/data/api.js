// 백엔드 선택: Supabase 키가 있으면 서버, 없으면 데모(localStorage).
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { createLocal } from './local.js';

let impl;
if (SUPABASE_URL && SUPABASE_ANON_KEY) {
  const { createSupa } = await import('./supa.js');
  impl = await createSupa({ url: SUPABASE_URL, key: SUPABASE_ANON_KEY });
} else {
  impl = createLocal();
}
export const api = impl;
