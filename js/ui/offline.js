// 서버에 닿지 못했을 때 보여 주는 화면. 다시 시도하면 앱을 새로 연다.
export function showOffline(root = document.getElementById('app')) {
  const d = document.createElement('div');
  d.className = 'offline-screen';
  d.innerHTML = `<img src="assets/logo-black.png" alt="" class="dark-logo-invert">
    <h1>인터넷 연결을 확인해 주세요</h1>
    <p class="muted">서버에 연결하지 못했어요. 와이파이나 데이터가 켜져 있는지 확인한 뒤 다시 시도해 주세요.</p>
    <button class="btn primary block" data-act="retry">다시 시도</button>`;
  d.querySelector('[data-act=retry]').onclick = () => location.reload();
  root.append(d);
  return d;
}
