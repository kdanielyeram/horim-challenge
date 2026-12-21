// 프로필 사진 기억장소: 닉네임 → 사진 주소. 회원 목록을 받을 때마다 채워지고,
// avatar() 가 사진이 있으면 글자 대신 사진을 그린다. (닉네임은 겹치지 않는다)
const faces = new Map();
export const faceOf = name => faces.get(String(name)) || null;
export function rememberFaces(members) {
  for (const m of members || []) {
    if (!m?.nickname) continue;
    if (m.avatarUrl) faces.set(m.nickname, m.avatarUrl); else faces.delete(m.nickname);
  }
}
