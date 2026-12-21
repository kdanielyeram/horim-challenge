// Supabase 연결 정보. 비워 두면 이 기기에만 저장하는 데모 모드로 돌아가요.
// anon 키는 공개돼도 괜찮은 키예요. 데이터 보호는 서버의 RLS 규칙이 맡아요.
export const SUPABASE_URL = 'https://hfcgisjdnrmjkskgdesr.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_-e70KfTOlzdju7NkTDlUBA_IQf299Ly';
// 폰 알림(푸시)용 공개 키. 짝이 되는 비밀 키는 Supabase Edge Function 의 비밀 설정(VAPID_PRIVATE_KEY)에만 둔다.
export const VAPID_PUBLIC_KEY = 'BDyCxHA00jCXh5wsL0J7InianUeJIeVEC-uo2HHO0Bt_76z_4Qvcf6JRFcZ7do--g12woapymuC4ttqiGQdGunk';
