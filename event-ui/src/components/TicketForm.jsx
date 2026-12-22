import { useState } from 'react';
import {
  Alert,
  Button,
  FormControl,
  FormControlLabel,
  FormLabel,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { createBooking, joinWaitlist } from '../api/api.js';
import { formatMoney } from '../lib/format.js';

function WaitlistButton({ tier }) {
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState('');

  async function handleJoin() {
    setBusy(true);
    setError('');
    try {
      await joinWaitlist({ tierId: tier.id, quantity: 1 });
      setJoined(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <div>
          <Typography variant="subtitle1">{tier.name}</Typography>
          <Typography color="text.secondary">
            {tier.priceCents === 0 ? 'Free' : formatMoney(tier.priceCents)} · Sold out
          </Typography>
        </div>
        {joined ? (
          <Alert severity="success">You are on the waitlist! Check My tickets for offers.</Alert>
        ) : (
          <Button variant="outlined" onClick={handleJoin} disabled={busy} sx={{ alignSelf: 'flex-start' }}>
            {busy ? 'Joining…' : 'Join waitlist'}
          </Button>
        )}
        {error && <Alert severity="error">{error}</Alert>}
      </Stack>
    </Paper>
  );
}

export default function TicketForm({ event, onBooked }) {
  const firstAvailable = event.tiers.find((t) => t.seatsLeft > 0);
  const soldOutTiers = event.tiers.filter((t) => t.seatsLeft === 0);
  const [tierId, setTierId] = useState(firstAvailable?.id ?? '');
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Everything below is calculated from state, never stored.
  const tier = event.tiers.find((t) => t.id === tierId) ?? firstAvailable;
  const max = tier ? Math.min(10, tier.seatsLeft) : 0;
  const invalid = !tier || !Number.isInteger(quantity) || quantity < 1 || quantity > max;
  const totalCents = invalid ? 0 : tier.priceCents * quantity;

  async function handleSubmit(e) {
    e.preventDefault();
    if (invalid) return;
    setBusy(true);
    setError('');
    try {
      onBooked(await createBooking({ tierId, quantity }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Stack spacing={3} sx={{ maxWidth: 560 }}>
      {!firstAvailable ? (
        <Alert severity="info">
          This event is sold out. Join a waitlist below and we will offer you a seat if one frees up.
        </Alert>
      ) : (
        <Paper variant="outlined" component="form" onSubmit={handleSubmit} sx={{ p: 3 }}>
          <Stack spacing={3}>
            <FormControl>
              <FormLabel id="tier-label">Ticket type</FormLabel>
              <RadioGroup
                aria-labelledby="tier-label"
                value={tierId}
                onChange={(e) => {
                  setTierId(e.target.value);
                  setQuantity(1);
                }}
              >
                {event.tiers.map((t) => (
                  <FormControlLabel
                    key={t.id}
                    value={t.id}
                    disabled={t.seatsLeft === 0}
                    control={<Radio />}
                    label={`${t.name} · ${formatMoney(t.priceCents)} · ${t.seatsLeft === 0 ? 'Sold out' : `${t.seatsLeft} left`}`}
                  />
                ))}
              </RadioGroup>
            </FormControl>

            <TextField
              label="Quantity"
              type="number"
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              error={invalid}
              helperText={`Choose 1 to ${max}`}
              slotProps={{ htmlInput: { min: 1, max } }}
              sx={{ maxWidth: 200 }}
            />

            <Typography variant="h6" aria-live="polite">
              Total: {formatMoney(totalCents)}
            </Typography>

            {error && <Alert severity="error">{error}</Alert>}

            <Button type="submit" variant="contained" size="large" disabled={invalid || busy}>
              {busy ? 'Reserving…' : 'Book tickets'}
            </Button>
          </Stack>
        </Paper>
      )}

      {soldOutTiers.length > 0 && (
        <Stack spacing={2}>
          <Typography variant="h6" component="h2">
            {firstAvailable ? 'Sold out? Join the waitlist' : 'Join the waitlist'}
          </Typography>
          {soldOutTiers.map((t) => (
            <WaitlistButton key={t.id} tier={t} />
          ))}
        </Stack>
      )}
    </Stack>
  );
}
