import { useCallback, useRef, useState } from 'react';
import { closeMedicalImage, processMedicalImage } from './api';

export default function useMedicalImage(initial) {
  const [scan, setScan] = useState(initial.scan);
  const [log, setLog] = useState(initial.imageLog);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(null);

  async function run(file, query, previous, brainMri = false) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setError('');
    setBusy(true);
    try {
      if (file?.size > 32 * 1024 * 1024) throw new Error('Choose an image up to 32 MiB.');
      // Open a demo at its original display, then run the same edit path as a typed instruction.
      const opened = await processMedicalImage(file, file ? '' : query, previous?.version, controller.signal, brainMri);
      setScan(opened.scan);
      setLog(items => [...items, opened.entry]);
      if (file && query) {
        const edited = await processMedicalImage(null, query, opened.scan.version, controller.signal);
        setScan(edited.scan);
        setLog(items => [...items, edited.entry]);
      }
      return true;
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message);
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  async function close() {
    if (busy) return;
    setBusy(true);
    try {
      await closeMedicalImage(scan.version);
      setScan(null);
      setError('');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  function open(files, instruction = '') {
    if (busy) return;
    if (files.length === 1) return run(files[0], instruction, scan);
    setError('Choose one medical image at a time.');
  }

  const restore = useCallback(snapshot => {
    setScan(snapshot.scan);
    setLog(snapshot.imageLog);
  }, []);
  return { scan, log, busy, error, open, ask: (query, brainMri) => run(null, query, scan, brainMri), close, restore };
}
