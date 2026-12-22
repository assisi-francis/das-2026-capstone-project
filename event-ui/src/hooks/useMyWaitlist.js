import { useCallback, useEffect, useState } from 'react';
import { listMyWaitlist } from '../api/api.js';

// loading -> ready | empty | error. reload() fetches fresh entries after an
// acceptance or when seats change elsewhere.
export function useMyWaitlist() {
  const [state, setState] = useState({ entries: [], status: 'loading', error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let cancelled = false;
    listMyWaitlist()
      .then(({ entries }) => {
        if (!cancelled) setState({ entries, status: entries.length ? 'ready' : 'empty', error: '' });
      })
      .catch((err) => {
        if (!cancelled) setState({ entries: [], status: 'error', error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return { ...state, reload };
}
