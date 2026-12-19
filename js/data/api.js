// 백엔드 선택: Supabase 키가 있으면 서버, 없으면 데모(localStorage).
// 서버 연결에 실패해도 앱이 멈추지 않게 mode: 'offline' 으로 알려 준다.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { createLocal } from './local.js';

let impl;
if (SUPABASE_URL && SUPABASE_ANON_KEY) {
  try {
    const { createSupa } = await import('./supa.js');
    impl = await createSupa({ url: SUPABASE_URL, key: SUPABASE_ANON_KEY });
  } catch (error) {
    impl = { mode: 'offline', error };
  }
} else {
  impl = createLocal();
}
export const api = impl;
