export function esc(v=''){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

export function setupInfoDialog() {
  const box = document.getElementById('info-dialog');
  const close = document.getElementById('dialog-close');
  close.onclick = () => box.close();
  box.onclick = event => {
    if (event.target !== box) return;
    const bounds = box.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) box.close();
  };
  return (title, html) => {
    box.classList.toggle('photo-dialog', title === 'Issue photo');
    document.getElementById('dialog-title').textContent = title;
    document.getElementById('dialog-content').innerHTML = html;
    if (!box.open) box.showModal();
    close.focus();
  };
}
