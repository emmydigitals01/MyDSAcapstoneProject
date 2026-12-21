import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Checkbox,
  CircularProgress,
  Divider,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Link as RouterLink, useLocation, useParams } from "react-router-dom";
import { useAuth } from "./auth/AuthContext.js";
import { createBooking, getEvent, joinWaitlist, payForBooking } from "./lib/api.js";
import { formatDate, formatMoney } from "./lib/format.js";

function formatHoldTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

export default function EventsPage() {
  const { id } = useParams();
  const location = useLocation();
  const { user, status: authStatus } = useAuth();
  const [requestVersion, setRequestVersion] = useState(0);
  const [result, setResult] = useState({
    eventId: null,
    event: null,
    loading: true,
    error: null,
  });
  const [quantities, setQuantities] = useState({});
  const [booking, setBooking] = useState(null);
  const [bookingAction, setBookingAction] = useState(null);
  const [bookingFeedback, setBookingFeedback] = useState({ eventId: null, error: null });
  const [availabilityIssue, setAvailabilityIssue] = useState({ eventId: null, message: "" });
  const [holdSeconds, setHoldSeconds] = useState(null);
  const [simulateDecline, setSimulateDecline] = useState(false);
  const [waitlistJoined, setWaitlistJoined] = useState({});
  const [waitlistActionId, setWaitlistActionId] = useState(null);
  const [waitlistFeedback, setWaitlistFeedback] = useState(null);

  useEffect(() => {
    let active = true;
    getEvent(id).then(
      (event) => {
        if (active) setResult({ eventId: id, event, loading: false, error: null });
      },
      (error) => {
        if (active) setResult({ eventId: id, event: null, loading: false, error });
      },
    );
    return () => {
      active = false;
    };
  }, [id, requestVersion]);

  const current = result.eventId === id
    ? result
    : { eventId: id, event: null, loading: true, error: null };
  const currentBooking = booking?.eventId === id ? booking : null;
  const bookedTier = current.event?.tiers?.find((tier) => tier.id === currentBooking?.tierId);
  const notFound = current.error?.status === 404 || current.error?.code === "NOT_FOUND";

  useEffect(() => {
    if (
      currentBooking?.status !== "pending" ||
      !Number.isFinite(currentBooking.holdRemainingMsAtReceipt)
    ) {
      return undefined;
    }
    const updateCountdown = () => {
      const elapsed = performance.now() - currentBooking.holdTimerStartedAt;
      const nextSeconds = Math.max(
        0,
        Math.ceil((currentBooking.holdRemainingMsAtReceipt - elapsed) / 1000),
      );
      setHoldSeconds((previous) => previous === nextSeconds ? previous : nextSeconds);
    };
    const initialTimer = window.setTimeout(updateCountdown, 0);
    const interval = window.setInterval(updateCountdown, 1000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [currentBooking]);

  async function refreshAvailability() {
    try {
      const event = await getEvent(id);
      setResult((previous) =>
        previous.eventId === id ? { ...previous, event, error: null } : previous,
      );
      setAvailabilityIssue({ eventId: id, message: "" });
    } catch (error) {
      setAvailabilityIssue({ eventId: id, message: error.message });
    }
  }

  async function joinTierWaitlist(tier) {
    setWaitlistActionId(tier.id);
    setWaitlistFeedback(null);
    try {
      await joinWaitlist(id, tier.id);
      setWaitlistJoined((previous) => ({ ...previous, [tier.id]: true }));
      setWaitlistFeedback({
        tierId: tier.id,
        severity: "success",
        message: "You joined the waitlist for this ticket tier.",
      });
    } catch (error) {
      if (error.code === "ALREADY_ON_WAITLIST") {
        setWaitlistJoined((previous) => ({ ...previous, [tier.id]: true }));
      }
      if (error.code === "NOT_SOLD_OUT") void refreshAvailability();
      setWaitlistFeedback({
        tierId: tier.id,
        severity: error.code === "ALREADY_ON_WAITLIST" ? "info" : "error",
        message: error.code === "ALREADY_ON_WAITLIST"
          ? "You are already on this tier's waitlist."
          : error.code === "NOT_SOLD_OUT"
            ? "Seats are available again. Refreshing availability."
            : error.message,
      });
    } finally {
      setWaitlistActionId(null);
    }
  }

  async function reserveTickets(event, tier, quantity) {
    setBookingAction("reserving");
    setBookingFeedback({ eventId: id, error: null });
    try {
      const createdBooking = await createBooking({
        eventId: event.id,
        tierId: tier.id,
        quantity,
      });
      const createdAt = Date.parse(createdBooking.createdAt);
      const serverNow = Date.parse(createdBooking.serverNow);
      const holdRemainingMsAtReceipt =
        Number.isFinite(createdAt) &&
        Number.isFinite(serverNow) &&
        Number.isFinite(createdBooking.holdDurationMs)
          ? createdAt + createdBooking.holdDurationMs - serverNow
          : null;
      const holdTimerStartedAt = performance.now();
      setBooking({
        ...createdBooking,
        holdRemainingMsAtReceipt,
        holdTimerStartedAt,
      });
      setHoldSeconds(
        Number.isFinite(holdRemainingMsAtReceipt)
          ? Math.max(0, Math.ceil(holdRemainingMsAtReceipt / 1000))
          : null,
      );
      void refreshAvailability();
    } catch (error) {
      setBookingFeedback({ eventId: id, error });
      if (error.code === "SOLD_OUT") void refreshAvailability();
    } finally {
      setBookingAction(null);
    }
  }

  async function pay() {
    if (!currentBooking) return;
    setBookingAction("paying");
    setBookingFeedback({ eventId: id, error: null });
    try {
      const paidBooking = await payForBooking(currentBooking.reference, {
        decline: import.meta.env.DEV && simulateDecline,
      });
      setBooking((previous) => previous ? { ...previous, ...paidBooking } : previous);
    } catch (error) {
      setBookingFeedback({ eventId: id, error });
      if (error.code === "BOOKING_EXPIRED") {
        setBooking((previous) => previous ? { ...previous, status: "expired" } : previous);
        void refreshAvailability();
      }
    } finally {
      setBookingAction(null);
    }
  }

  function startAnotherBooking() {
    setBooking(null);
    setHoldSeconds(null);
    setBookingFeedback({ eventId: id, error: null });
  }

  return (
    <Stack spacing={3} sx={{ py: { xs: 2, md: 5 } }}>
      <Button component={RouterLink} to="/" sx={{ alignSelf: "flex-start" }}>
        ← Browse events
      </Button>

      {current.loading && (
        <Stack spacing={2} sx={{ alignItems: "center", py: 6 }}>
          <CircularProgress aria-label="Loading event" />
          <Typography color="text.secondary">Loading event details…</Typography>
        </Stack>
      )}

      {!current.loading && notFound && (
        <Alert
          severity="info"
          action={<Button component={RouterLink} to="/" color="inherit">Browse events</Button>}
        >
          This event could not be found. It may have been unpublished or removed.
        </Alert>
      )}

      {!current.loading && current.error && !notFound && (
        <Alert
          severity="error"
          action={(
            <Button
              color="inherit"
              onClick={() => setRequestVersion((version) => version + 1)}
            >
              Try again
            </Button>
          )}
        >
          Could not load event details: {current.error.message}
        </Alert>
      )}

      {!current.loading && current.event && (
        <>
          <Box>
            <Typography variant="h3" component="h1" gutterBottom>
              {current.event.title}
            </Typography>
            <Typography variant="h6" color="text.secondary">
              {formatDate(current.event.date)} · {current.event.city}
            </Typography>
            <Typography color="text.secondary">{current.event.venue}</Typography>
          </Box>

          {!user && authStatus === "signed-out" && (
            <Alert
              severity="info"
              action={(
                <Stack direction="row" gap={1}>
                  <Button
                    component={RouterLink}
                    to="/login"
                    state={{ from: location }}
                    color="inherit"
                  >
                    Sign in
                  </Button>
                  <Button
                    component={RouterLink}
                    to="/signup"
                    state={{ from: location }}
                    color="inherit"
                  >
                    Create account
                  </Button>
                </Stack>
              )}
            >
              Sign in or create an account to reserve tickets.
            </Alert>
          )}

          {availabilityIssue.eventId === id && availabilityIssue.message && (
            <Alert severity="warning">
              Booking was processed, but ticket availability could not be refreshed: {availabilityIssue.message}
            </Alert>
          )}

          {bookingFeedback.eventId === id && bookingFeedback.error && (
            <Alert severity={bookingFeedback.error.code === "PAYMENT_DECLINED" ? "warning" : "error"}>
              {bookingFeedback.error.code === "PAYMENT_DECLINED"
                ? "Payment was declined. Your seats are still held; you can try again before the timer expires."
                : bookingFeedback.error.code === "BOOKING_EXPIRED"
                  ? "This booking hold has expired. Start a new booking to try again."
                  : bookingFeedback.error.message}
            </Alert>
          )}

          <Box>
            <Typography variant="h5" component="h2" gutterBottom>
              Ticket options
            </Typography>
            {current.event.tiers?.length ? (
              <Stack spacing={2}>
                {current.event.tiers.map((tier) => {
                  const available = Number.isFinite(tier.seatsLeft) ? tier.seatsLeft : null;
                  const maxQuantity = Math.min(10, available ?? 0);
                  const quantity = quantities[tier.id] ?? "1";
                  const quantityNumber = Number(quantity);
                  const tierIsAvailable = maxQuantity > 0;
                  const hasCurrentBooking = Boolean(currentBooking);
                  return (
                    <Card key={tier.id}>
                      <CardContent>
                        <Stack spacing={2}>
                          <Stack
                            direction={{ xs: "column", sm: "row" }}
                            gap={2}
                            sx={{
                              alignItems: { sm: "center" },
                              justifyContent: "space-between",
                            }}
                          >
                            <Box>
                              <Typography variant="h6" component="h3">{tier.name}</Typography>
                              <Typography variant="h5" color="primary.main">
                                {formatMoney(tier.priceCents)}
                              </Typography>
                            </Box>
                            <Chip
                              color={tierIsAvailable ? "success" : "default"}
                              label={
                                available === null
                                  ? "Availability unavailable"
                                  : tierIsAvailable
                                    ? `${available} ${available === 1 ? "ticket" : "tickets"} available`
                                    : "Sold out"
                              }
                            />
                          </Stack>
                          {user && tierIsAvailable && (
                            <Stack
                              component="form"
                              direction={{ xs: "column", sm: "row" }}
                              spacing={2}
                              onSubmit={(submitEvent) => {
                                submitEvent.preventDefault();
                                if (!submitEvent.currentTarget.reportValidity()) return;
                                void reserveTickets(
                                  current.event,
                                  tier,
                                  quantityNumber,
                                );
                              }}
                            >
                              <TextField
                                name={`quantity-${tier.id}`}
                                label="Quantity"
                                type="number"
                                value={quantity}
                                onChange={(changeEvent) => {
                                  setQuantities((previous) => ({
                                    ...previous,
                                    [tier.id]: changeEvent.target.value,
                                  }));
                                }}
                                slotProps={{
                                  htmlInput: { min: 1, max: maxQuantity, step: 1 },
                                }}
                                sx={{ width: { xs: "100%", sm: 150 } }}
                              />
                              <Button
                                type="submit"
                                variant="contained"
                                disabled={Boolean(bookingAction) || hasCurrentBooking}
                              >
                                {bookingAction === "reserving"
                                  ? "Reserving…"
                                  : `Reserve ${Number.isInteger(quantityNumber) && quantityNumber > 0
                                    ? quantityNumber
                                    : 1} ticket${quantityNumber === 1 ? "" : "s"}`}
                              </Button>
                            </Stack>
                          )}
                          {user && available === 0 && (
                            <Button
                              variant="outlined"
                              onClick={() => joinTierWaitlist(tier)}
                              disabled={
                                Boolean(waitlistActionId) ||
                                Boolean(waitlistJoined[tier.id])
                              }
                              sx={{ alignSelf: "flex-start" }}
                            >
                              {waitlistActionId === tier.id
                                ? "Joining…"
                                : waitlistJoined[tier.id]
                                  ? "Joined waitlist"
                                  : "Join waitlist"}
                            </Button>
                          )}
                          {waitlistFeedback?.tierId === tier.id && (
                            <Alert severity={waitlistFeedback.severity}>
                              {waitlistFeedback.message}
                            </Alert>
                          )}
                        </Stack>
                      </CardContent>
                    </Card>
                  );
                })}
              </Stack>
            ) : (
              <Alert severity="info">Ticket tiers are not currently available.</Alert>
            )}
          </Box>

          {currentBooking && (
            <Card variant="outlined">
              <CardContent>
                <Stack spacing={2}>
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    gap={1}
                    sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
                  >
                    <Typography variant="h5" component="h2">Your booking</Typography>
                    <Chip
                      color={currentBooking.status === "paid" ? "success" : "default"}
                      label={currentBooking.status}
                    />
                  </Stack>
                  <Typography>
                    {currentBooking.quantity} ticket{currentBooking.quantity === 1 ? "" : "s"}
                    {bookedTier ? ` · ${bookedTier.name} tier` : ""} ·{" "}
                    Total {formatMoney(currentBooking.totalCents)}
                  </Typography>
                  <Typography color="text.secondary">
                    Booking reference: {currentBooking.reference}
                  </Typography>
                  {currentBooking.status === "pending" && (
                    <>
                      <Alert severity={holdSeconds === 0 ? "warning" : "info"}>
                        {holdSeconds === null
                          ? "The hold countdown could not be calculated from the server response."
                          : holdSeconds === 0
                            ? "The hold time has elapsed. The server will release these seats; you can start a new booking."
                            : `Seats are held for ${formatHoldTime(holdSeconds)}. The timer is anchored to server time.`}
                      </Alert>
                      <Typography variant="body2" color="text.secondary">
                        Demo checkout: payment is simulated. No card details are requested or stored.
                      </Typography>
                      {import.meta.env.DEV && (
                        <FormControlLabel
                          control={(
                            <Checkbox
                              checked={simulateDecline}
                              onChange={(event) => setSimulateDecline(event.target.checked)}
                            />
                          )}
                          label="Test mode: simulate a declined payment"
                        />
                      )}
                      <Button
                        variant="contained"
                        onClick={pay}
                        disabled={Boolean(bookingAction)}
                      >
                        {bookingAction === "paying"
                          ? "Processing…"
                          : `Pay ${formatMoney(currentBooking.totalCents)}`}
                      </Button>
                      {holdSeconds === 0 && (
                        <Button onClick={startAnotherBooking}>
                          Start a new booking
                        </Button>
                      )}
                    </>
                  )}
                  {currentBooking.status === "paid" && (
                    <>
                      <Alert severity="success">Payment complete. Your booking is confirmed.</Alert>
                      <Button onClick={startAnotherBooking}>Book another ticket</Button>
                    </>
                  )}
                  {currentBooking.status === "expired" && (
                    <Button onClick={startAnotherBooking}>Start a new booking</Button>
                  )}
                </Stack>
              </CardContent>
            </Card>
          )}

          <Divider />
        </>
      )}
    </Stack>
  );
}
