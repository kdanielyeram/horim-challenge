// 앱 버전: sw.js 의 VERSION(horimch-…)과 같아야 한다(테스트가 확인).
export const APP_VERSION = 'v33';
// 서버 설정(supabase/schema.sql) 버전. schema.sql 을 바꾸면 여기와 schema.sql 의 schema_version() 을 같이 올린다(테스트가 확인).
// 서버가 이보다 낮으면 사범님 홈에 '서버 업데이트 필요' 안내가 뜬다.
export const SCHEMA_VERSION = 24;
