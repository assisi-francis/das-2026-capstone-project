import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { checkinTicket, listEvents } from '../api/api.js';
import { formatDate } from '../lib/format.js';

export default function Staff() {
  const [events, setEvents] = useState([]);
  const [eventId, setEventId] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let cancelled = false;
    // Optional event check: if events fail to load, staff can still check in "any event".
    listEvents({ limit: 100, offset: 0 })
      .then(({ events: list }) => {
        if (!cancelled) setEvents(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) return;
    setBusy(true);
    setResult(null);
    try {
      const admitted = await checkinTicket({ token: trimmed, eventId: eventId || undefined });
      setResult({ ok: true, admitted });
      setToken('');
    } catch (err) {
      setResult({ ok: false, code: err.code ?? 'ERROR', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={3} sx={{ maxWidth: 640 }}>
      <Typography variant="h4" component="h1">
        Check-in
      </Typography>

      <Paper variant="outlined" component="form" onSubmit={handleSubmit} sx={{ p: 3 }}>
        <Stack spacing={3}>
          <FormControl fullWidth>
            <InputLabel id="checkin-event-label">Event (optional check)</InputLabel>
            <Select
              labelId="checkin-event-label"
              label="Event (optional check)"
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
            >
              <MenuItem value="">Any event</MenuItem>
              {events.map((event) => (
                <MenuItem key={event.id} value={event.id}>
                  {event.title} ({event.city})
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <TextField
            label="Ticket QR code token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            required
            autoComplete="off"
            placeholder="Paste scanned QR token"
            fullWidth
          />

          <Button type="submit" variant="contained" size="large" disabled={busy || !token.trim()}>
            {busy ? 'Verifying…' : 'Verify & admit'}
          </Button>
        </Stack>
      </Paper>

      {result && (
        <Alert severity={result.ok ? 'success' : 'error'}>
          {result.ok ? (
            <Stack spacing={0.5}>
              <Typography component="strong">Admitted</Typography>
              <Typography>
                {result.admitted.eventTitle ?? 'Event'} — {result.admitted.quantity} ×{' '}
                {result.admitted.tierName ?? 'Ticket'}
              </Typography>
              <Typography variant="body2">
                Reference: {result.admitted.reference} · Checked in at {formatDate(result.admitted.checkedInAt)}
              </Typography>
            </Stack>
          ) : (
            <>
              <Typography component="strong">Rejected ({result.code})</Typography>
              <Typography>{result.message}</Typography>
            </>
          )}
        </Alert>
      )}
    </Stack>
  );
}
