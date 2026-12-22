import { useCallback, useEffect, useState } from 'react';
import { listMyBookings } from '../api/api.js';

// loading -> ready | empty | error, same pattern as useEvents.
export function useMyBookings() {
  const [state, setState] = useState({ bookings: [], status: 'loading', error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let cancelled = false;
    listMyBookings()
      .then(({ bookings }) => {
        if (!cancelled) setState({ bookings, status: bookings.length ? 'ready' : 'empty', error: '' });
      })
      .catch((err) => {
        if (!cancelled) setState({ bookings: [], status: 'error', error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return { ...state, reload };
}
