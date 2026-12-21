import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Stack,
  Typography,
} from "@mui/material";
import {
  acceptWaitlistOffer,
  cancelBooking,
  getRefundQuote,
  getTicketQr,
  listBookings,
  listWaitlistOffers,
  payForBooking,
} from "../lib/api.js";
import { formatMoney } from "../lib/format.js";

function calculateRemainingMs(deadline, serverNow) {
  const deadlineMs = Date.parse(deadline);
  const serverNowMs = Date.parse(serverNow);
  return Number.isFinite(deadlineMs) && Number.isFinite(serverNowMs)
    ? deadlineMs - serverNowMs
    : null;
}

function bookingRemainingMs(booking) {
  const createdAtMs = Date.parse(booking.createdAt);
  const serverNowMs = Date.parse(booking.serverNow);
  if (
    !Number.isFinite(createdAtMs) ||
    !Number.isFinite(serverNowMs) ||
    !Number.isFinite(booking.holdDurationMs)
  ) {
    return null;
  }
  return createdAtMs + booking.holdDurationMs - serverNowMs;
}

function secondsFromRemainingMs(remainingMs) {
  return Number.isFinite(remainingMs)
    ? Math.max(0, Math.ceil(remainingMs / 1000))
    : null;
}

function formatCountdown(seconds) {
  if (!Number.isFinite(seconds)) return "Countdown unavailable";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function statusColor(status) {
  if (status === "paid" || status === "accepted") return "success";
  if (status === "pending" || status === "offered") return "primary";
  if (status === "refunded" || status === "cancelled" || status === "expired") {
    return "default";
  }
  return "warning";
}

export default function TicketsPage() {
  const [bookings, setBookings] = useState([]);
  const [offers, setOffers] = useState([]);
  const [bookingCountdowns, setBookingCountdowns] = useState({});
  const [offerCountdowns, setOfferCountdowns] = useState({});
  const [qrCodes, setQrCodes] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const [payingReference, setPayingReference] = useState(null);
  const [acceptingOfferId, setAcceptingOfferId] = useState(null);
  const [cancelDialog, setCancelDialog] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([listBookings(), listWaitlistOffers()]).then(
      async ([nextBookings, nextOffers]) => {
        const paidBookings = nextBookings.filter((booking) => booking.status === "paid");
        const qrEntries = await Promise.all(paidBookings.map(async (booking) => {
          try {
            const result = await getTicketQr(booking.reference);
            return [booking.reference, {
              dataUrl: result.dataUrl,
              shortId: result.shortId,
              error: "",
            }];
          } catch (error) {
            return [booking.reference, { dataUrl: "", error: error.message }];
          }
        }));

        if (!active) return;
        const receivedAt = performance.now();
        const preparedBookings = nextBookings.map((booking) => ({
          ...booking,
          receivedAt,
          remainingMsAtReceipt: booking.status === "pending"
            ? bookingRemainingMs(booking)
            : null,
        }));
        const preparedOffers = nextOffers.map((offer) => ({
          ...offer,
          receivedAt,
          remainingMsAtReceipt: offer.status === "offered"
            ? calculateRemainingMs(offer.expiresAt, offer.serverNow)
            : null,
        }));

        setBookings(preparedBookings);
        setOffers(preparedOffers);
        setQrCodes(Object.fromEntries(qrEntries));
        setBookingCountdowns(Object.fromEntries(
          preparedBookings
            .filter((booking) => booking.status === "pending")
            .map((booking) => [
              booking.reference,
              secondsFromRemainingMs(booking.remainingMsAtReceipt),
            ]),
        ));
        setOfferCountdowns(Object.fromEntries(
          preparedOffers
            .filter((offer) => offer.status === "offered")
            .map((offer) => [
              offer.id,
              secondsFromRemainingMs(offer.remainingMsAtReceipt),
            ]),
        ));
        setLoadError("");
        setLoading(false);
      },
      (error) => {
        if (!active) return;
        setLoadError(error.message);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [reloadVersion]);

  useEffect(() => {
    const activeBookings = bookings.filter((booking) =>
      booking.status === "pending" && Number.isFinite(booking.remainingMsAtReceipt),
    );
    const activeOffers = offers.filter((offer) =>
      offer.status === "offered" && Number.isFinite(offer.remainingMsAtReceipt),
    );
    if (activeBookings.length === 0 && activeOffers.length === 0) return undefined;

    const updateCountdowns = () => {
      const now = performance.now();
      setBookingCountdowns(Object.fromEntries(
        activeBookings.map((booking) => [
          booking.reference,
          secondsFromRemainingMs(
            booking.remainingMsAtReceipt - (now - booking.receivedAt),
          ),
        ]),
      ));
      setOfferCountdowns(Object.fromEntries(
        activeOffers.map((offer) => [
          offer.id,
          secondsFromRemainingMs(
            offer.remainingMsAtReceipt - (now - offer.receivedAt),
          ),
        ]),
      ));
    };
    const initialTimer = window.setTimeout(updateCountdowns, 0);
    const interval = window.setInterval(updateCountdowns, 1000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [bookings, offers]);

  function reload({ preserveActionError = false } = {}) {
    setLoadError("");
    if (!preserveActionError) setActionError("");
    setLoading(true);
    setReloadVersion((version) => version + 1);
  }

  async function payPendingBooking(booking) {
    setPayingReference(booking.reference);
    setActionError("");
    setNotice("");
    try {
      await payForBooking(booking.reference);
      setNotice(`Payment received for booking ${booking.reference}.`);
      reload();
    } catch (error) {
      setActionError(
        error.code === "PAYMENT_DECLINED"
          ? "Payment was declined. Your seats remain held until the countdown expires; you can retry."
          : error.message,
      );
    } finally {
      setPayingReference(null);
    }
  }

  async function openCancellation(booking) {
    setActionError("");
    setNotice("");
    if (booking.status === "pending") {
      setCancelDialog({
        booking,
        refundCents: 0,
        quoteLoading: false,
        eventStarted: false,
        error: "",
      });
      return;
    }

    setCancelDialog({
      booking,
      refundCents: null,
      quoteLoading: true,
      eventStarted: false,
      error: "",
    });
    try {
      const quote = await getRefundQuote(booking.reference);
      setCancelDialog((current) => current?.booking.reference === booking.reference
        ? { ...current, refundCents: quote.amountCents, quoteLoading: false }
        : current);
    } catch (error) {
      if (error.code === "EVENT_STARTED") {
        setCancelDialog((current) => current?.booking.reference === booking.reference
          ? { ...current, refundCents: 0, quoteLoading: false, eventStarted: true }
          : current);
      } else {
        setCancelDialog((current) => current?.booking.reference === booking.reference
          ? { ...current, quoteLoading: false, error: error.message }
          : current);
      }
    }
  }

  async function confirmCancellation() {
    if (!cancelDialog) return;
    setCancelling(true);
    setActionError("");
    try {
      const cancelled = await cancelBooking(cancelDialog.booking.reference);
      setNotice(
        cancelled.status === "refunded"
          ? `Booking cancelled. Refund: ${formatMoney(cancelled.refundCents ?? cancelDialog.refundCents)}.`
          : "Reservation cancelled and seats released.",
      );
      setCancelDialog(null);
      reload();
    } catch (error) {
      setCancelDialog((current) => current
        ? { ...current, error: error.message }
        : current);
    } finally {
      setCancelling(false);
    }
  }

  async function acceptOffer(offer) {
    setAcceptingOfferId(offer.id);
    setActionError("");
    setNotice("");
    try {
      await acceptWaitlistOffer(offer.id);
      setNotice("Waitlist offer accepted. The booking is now available below.");
      reload();
    } catch (error) {
      setActionError(
        error.code === "OFFER_EXPIRED"
          ? "This waitlist offer has expired. The next person will be offered the seats."
          : error.message,
      );
      if (error.code === "OFFER_EXPIRED") reload({ preserveActionError: true });
    } finally {
      setAcceptingOfferId(null);
    }
  }

  const isEmpty = !loading && !loadError && bookings.length === 0 && offers.length === 0;

  return (
    <Stack spacing={3} sx={{ py: { xs: 2, md: 5 } }}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1}
        sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
      >
        <Box>
          <Typography variant="h3" component="h1">Your tickets</Typography>
          <Typography color="text.secondary">
            Manage reservations, paid tickets, and waitlist offers.
          </Typography>
        </Box>
        <Button onClick={reload} disabled={loading}>Refresh</Button>
      </Stack>

      {loadError && (
        <Alert
          severity="error"
          action={<Button color="inherit" onClick={reload}>Try again</Button>}
        >
          Could not load tickets: {loadError}
        </Alert>
      )}
      {actionError && <Alert severity="error">{actionError}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}

      {loading && (
        <Stack spacing={2} sx={{ alignItems: "center", py: 5 }}>
          <CircularProgress aria-label="Loading tickets" />
          <Typography color="text.secondary">Loading your bookings and offers…</Typography>
        </Stack>
      )}

      {!loading && !loadError && (
        <>
          <Box>
            <Typography variant="h5" component="h2" gutterBottom>
              Bookings
            </Typography>
            {bookings.length === 0 ? (
              <Alert severity="info">You do not have any bookings yet.</Alert>
            ) : (
              <Stack spacing={2}>
                {bookings.map((booking) => {
                  const qr = qrCodes[booking.reference];
                  const holdSeconds = bookingCountdowns[booking.reference];
                  const canPay = booking.status === "pending";
                  const canCancel = booking.status === "pending" || booking.status === "paid";
                  return (
                    <Card key={booking.reference} variant="outlined">
                      <CardContent>
                        <Stack spacing={2}>
                          <Stack
                            direction={{ xs: "column", sm: "row" }}
                            spacing={1}
                            sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
                          >
                            <Typography variant="h6" component="h3">
                              Booking {booking.reference}
                            </Typography>
                            <Chip color={statusColor(booking.status)} label={booking.status} />
                          </Stack>
                          <Typography>
                            Event {booking.eventId} · Tier {booking.tierId}
                          </Typography>
                          <Typography>
                            {booking.quantity} ticket{booking.quantity === 1 ? "" : "s"} ·{" "}
                            {formatMoney(booking.totalCents)}
                          </Typography>
                          <Typography color="text.secondary">
                            Short check-in ID: <strong>{booking.reference}</strong>
                          </Typography>

                          {canPay && (
                            <>
                              <Alert severity={holdSeconds === 0 ? "warning" : "info"}>
                                {holdSeconds === null
                                  ? "Hold countdown unavailable; the server will validate the payment deadline."
                                  : holdSeconds === 0
                                    ? "The hold deadline has passed or is imminent. The server will verify it when you pay."
                                    : `Seats held for ${formatCountdown(holdSeconds)}.`}
                              </Alert>
                              <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                                <Button
                                  variant="contained"
                                  onClick={() => payPendingBooking(booking)}
                                  disabled={Boolean(payingReference)}
                                >
                                  {payingReference === booking.reference
                                    ? "Processing…"
                                    : `Pay ${formatMoney(booking.totalCents)}`}
                                </Button>
                                {canCancel && (
                                  <Button
                                    color="inherit"
                                    onClick={() => openCancellation(booking)}
                                    disabled={Boolean(payingReference) || cancelling}
                                  >
                                    Cancel reservation
                                  </Button>
                                )}
                              </Stack>
                            </>
                          )}

                          {booking.status === "paid" && (
                            <>
                              {qr?.dataUrl ? (
                                <Box
                                  component="img"
                                  src={qr.dataUrl}
                                  alt={`Ticket QR code for booking ${booking.reference}`}
                                  sx={{ height: 220, objectFit: "contain", width: 220 }}
                                />
                              ) : (
                                <Alert severity="warning">
                                  Ticket QR unavailable{qr?.error ? `: ${qr.error}` : "."}
                                </Alert>
                              )}
                              <Button
                                color="inherit"
                                onClick={() => openCancellation(booking)}
                                disabled={cancelling}
                                sx={{ alignSelf: "flex-start" }}
                              >
                                Cancel & request refund
                              </Button>
                            </>
                          )}

                          {booking.status === "refunded" && (
                            <Alert severity="info">This booking was refunded and is no longer valid for entry.</Alert>
                          )}
                          {booking.status === "cancelled" && (
                            <Alert severity="info">This reservation was cancelled.</Alert>
                          )}
                        </Stack>
                      </CardContent>
                    </Card>
                  );
                })}
              </Stack>
            )}
          </Box>

          <Divider />

          <Box>
            <Typography variant="h5" component="h2" gutterBottom>
              Waitlist offers
            </Typography>
            {offers.length === 0 ? (
              <Alert severity="info">You have no waitlist offers.</Alert>
            ) : (
              <Stack spacing={2}>
                {offers.map((offer) => {
                  const seconds = offerCountdowns[offer.id];
                  const isOffered = offer.status === "offered";
                  return (
                    <Card key={offer.id} variant="outlined">
                      <CardContent>
                        <Stack spacing={1.5}>
                          <Stack
                            direction={{ xs: "column", sm: "row" }}
                            spacing={1}
                            sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
                          >
                            <Typography variant="h6" component="h3">
                              {isOffered ? "Waitlist seat offer" : "Waitlist offer"}
                            </Typography>
                            <Chip color={statusColor(offer.status)} label={offer.status} />
                          </Stack>
                          <Typography>
                            Event {offer.eventId} · Tier {offer.tierId} ·{" "}
                            {offer.quantity} ticket{offer.quantity === 1 ? "" : "s"}
                          </Typography>
                          {isOffered && (
                            <>
                              <Alert severity={seconds === 0 ? "warning" : "info"}>
                                {seconds === null
                                  ? `Offer expires ${new Date(offer.expiresAt).toLocaleString()}.`
                                  : seconds === 0
                                    ? "The offer deadline has passed or is imminent; acceptance will be checked by the server."
                                    : `Accept within ${formatCountdown(seconds)}.`}
                              </Alert>
                              <Button
                                variant="contained"
                                onClick={() => acceptOffer(offer)}
                                disabled={Boolean(acceptingOfferId)}
                                sx={{ alignSelf: "flex-start" }}
                              >
                                {acceptingOfferId === offer.id ? "Accepting…" : "Accept offer"}
                              </Button>
                            </>
                          )}
                        </Stack>
                      </CardContent>
                    </Card>
                  );
                })}
              </Stack>
            )}
          </Box>
        </>
      )}

      {isEmpty && (
        <Alert severity="info">
          You have no bookings or waitlist offers yet. Browse events to get started.
        </Alert>
      )}

      <Dialog
        open={Boolean(cancelDialog)}
        onClose={() => {
          if (!cancelling) setCancelDialog(null);
        }}
        fullWidth
        maxWidth="xs"
      >
        {cancelDialog && (
          <>
            <DialogTitle>
              {cancelDialog.booking.status === "paid" ? "Cancel and refund booking?" : "Cancel reservation?"}
            </DialogTitle>
            <DialogContent>
              <Stack spacing={2} sx={{ pt: 1 }}>
                {cancelDialog.quoteLoading ? (
                  <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
                    <CircularProgress size={22} />
                    <Typography>Getting your refund quote…</Typography>
                  </Stack>
                ) : cancelDialog.error ? (
                  <Alert severity="error">{cancelDialog.error}</Alert>
                ) : (
                  <>
                    <Typography>
                      Refund amount: <strong>{formatMoney(cancelDialog.refundCents)}</strong>
                    </Typography>
                    {cancelDialog.booking.status === "pending" ? (
                      <Typography color="text.secondary">
                        No payment has been taken. Cancelling releases the reserved seats.
                      </Typography>
                    ) : cancelDialog.eventStarted ? (
                      <Typography color="text.secondary">
                        The event has started, so this cancellation is not refundable.
                      </Typography>
                    ) : (
                      <Typography color="text.secondary">
                        Confirming will cancel this paid booking and process the quoted refund.
                      </Typography>
                    )}
                  </>
                )}
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setCancelDialog(null)} disabled={cancelling}>
                Keep booking
              </Button>
              <Button
                color="error"
                onClick={confirmCancellation}
                disabled={
                  cancelling ||
                  cancelDialog.quoteLoading ||
                  Boolean(cancelDialog.error)
                }
              >
                {cancelling ? "Cancelling…" : "Confirm cancellation"}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </Stack>
  );
}
