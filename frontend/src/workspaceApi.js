export const API_BASE = import.meta.env.VITE_API_BASE_URL || '';
const KEY = `talk-to-data.workspace.v1:${API_BASE || location.origin}${import.meta.env.VITE_WORKSPACE_SCOPE || ''}`;
let workspaceKey;
let opening;

export async function workspaceFetch(url, options = {}) {
  const headers = new Headers(options.headers);
  headers.set('X-Workspace', workspaceKey);
  const response = await fetch(url, { ...options, headers, cache: 'no-store' });
  if (response.status === 410) window.dispatchEvent(new Event('workspace-ended'));
  return response;
}

export function openWorkspace() {
  if (opening) return opening;
  async function open() {
    const key = localStorage.getItem(KEY);
    const url = `${API_BASE}/api/workspace`;
    if (key) {
      const res = await fetch(url, { headers: { 'X-Workspace': key }, cache: 'no-store' });
      if (res.ok) {
        workspaceKey = key;
        return res.json();
      }
      if (res.status !== 410) throw new Error('Workspace unavailable');
    }
    const res = await fetch(url, { method: 'POST', cache: 'no-store' });
    if (!res.ok) throw new Error('Workspace unavailable');
    const data = await res.json();
    localStorage.setItem(KEY, data.key);
    workspaceKey = data.key;
    return data;
  }
  const request = navigator.locks ? navigator.locks.request(KEY, open) : open();
  opening = request.finally(() => { opening = null; });
  return opening;
}

export async function restoreWorkspace() {
  const res = await workspaceFetch(`${API_BASE}/api/workspace`);
  if (!res.ok) throw new Error('Workspace unavailable');
  return res.json();
}

export async function saveNotice(content, intent, query = '') {
  const res = await workspaceFetch(`${API_BASE}/api/workspace/notice`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, intent, query }),
  });
  if (!res.ok) throw new Error('Could not save the message.');
}
