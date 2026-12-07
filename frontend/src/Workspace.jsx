import { useEffect, useState } from 'react';
import App from './App';
import { openWorkspace } from './workspaceApi';

export default function Workspace() {
  const [initial, setInitial] = useState(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let active = true;
    let timer;
    async function connect() {
      try {
        const snapshot = await openWorkspace();
        if (active) setInitial(snapshot);
      } catch {
        if (active) {
          setOffline(true);
          timer = setTimeout(connect, 3000);
        }
      }
    }
    connect();
    const restart = () => window.location.reload();
    window.addEventListener('workspace-ended', restart);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('workspace-ended', restart);
    };
  }, []);
  if (!initial) return <main className="connection-screen"><h1>Talk to Data</h1>
    <p role="status">{offline ? 'Waiting for the workspace server to reconnect…' : 'Opening workspace…'}</p></main>;
  return <App initial={initial} />;
}
