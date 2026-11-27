export const sessionChangeKey = 'snap-send-member-change';

export async function signOutSession() {
  const response = await fetch('/api/access/signout', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: {'Content-Type': 'application/json', Accept: 'application/json'}, body: '{}'
  });
  if (!response.ok && response.status !== 401) throw new Error('Sign-out could not be confirmed.');
  try {
    const channel = new BroadcastChannel(sessionChangeKey);
    channel.postMessage('check');
    channel.close();
  } catch {
    try { localStorage.setItem(sessionChangeKey, crypto.randomUUID()); } catch {}
  }
}
