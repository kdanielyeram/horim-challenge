// 앱 전역 상태: 로그인한 회원.
import { api } from './data/api.js';
export const state = { me: null };
export async function refreshMe() { state.me = await api.auth.me(); return state.me; }
export const isCoach = () => state.me?.role === 'coach';
