import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useAuth } from "../auth/AuthContext.js";
import {
  changeActiveContext,
  checkInTicket,
  listWorkspaceEvents,
} from "../lib/api.js";

export default function CheckinPage() {
  const { workspaces } = useAuth();
  const directEventMemberships = useMemo(
    () => workspaces.filter((membership) =>
      membership.eventId &&
      ["owner", "co_organizer", "staff"].includes(membership.role),
    ),
    [workspaces],
  );
  const organizerWorkspaces = useMemo(
    () => workspaces.filter((membership) =>
      membership.eventId === null &&
      ["owner", "co_organizer"].includes(membership.role),
    ),
    [workspaces],
  );

  const [eventOptions, setEventOptions] = useState(() =>
    directEventMemberships.map((membership) => ({
      id: membership.eventId,
      title: `Event ${membership.eventId}`,
      workspaceId: membership.workspaceId,
    })),
  );
  const [selectedEventId, setSelectedEventId] = useState(
    directEventMemberships[0]?.eventId ?? "",
  );
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const detectorRef = useRef(null);
  const intervalRef = useRef(null);

  useEffect(() => {
    let active = true;
    if (organizerWorkspaces.length === 0) return undefined;

    Promise.all(organizerWorkspaces.map(async (membership) => {
      const events = await listWorkspaceEvents(membership.id);
      return events.map((event) => ({
        id: event.id,
        title: event.title,
        workspaceId: membership.id,
      }));
    })).then(
      (groups) => {
        if (!active) return;
        setEventOptions(() => {
          const combined = new Map(
            [...directEventMemberships, ...groups.flat()].map((entry) => [
              entry.eventId ?? entry.id,
              {
                id: entry.eventId ?? entry.id,
                title: entry.title ?? `Event ${entry.eventId ?? entry.id}`,
                workspaceId: entry.workspaceId,
              },
            ]),
          );
          const next = [...combined.values()];
          setSelectedEventId((currentId) => currentId || next[0]?.id || "");
          return next;
        });
      },
      (requestError) => {
        if (!active) return;
        setError(requestError.message);
      },
    );
    return () => {
      active = false;
    };
  }, [directEventMemberships, organizerWorkspaces]);

  useEffect(() => () => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  function stopScanning() {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }

  async function startScanning() {
    setError("");
    setNotice("");
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) {
      setError("Camera QR scanning is not supported here. Paste the ticket code instead.");
      return;
    }

    try {
      stopScanning();
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      detectorRef.current = detector;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
      });
      streamRef.current = stream;
      if (!videoRef.current) return;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setScanning(true);

      let scanningFrame = false;
      intervalRef.current = window.setInterval(async () => {
        if (scanningFrame || !videoRef.current || !detectorRef.current) return;
        scanningFrame = true;
        try {
          const detected = await detectorRef.current.detect(videoRef.current);
          if (detected.length > 0) {
            setCode(detected[0].rawValue);
            setNotice("Ticket code captured. Review it and select Check in.");
            stopScanning();
          }
        } catch (scanError) {
          setError(`Camera scan failed: ${scanError.message}`);
          stopScanning();
        } finally {
          scanningFrame = false;
        }
      }, 300);
    } catch (cameraError) {
      stopScanning();
      setError(`Camera could not start: ${cameraError.message}`);
    }
  }

  async function submitCheckin(event) {
    event.preventDefault();
    if (!selectedEventId) {
      setError("Select an event before checking in.");
      return;
    }
    if (!code.trim()) {
      setError("Paste or scan a ticket code.");
      return;
    }

    const selectedEvent = eventOptions.find((option) => option.id === selectedEventId);
    if (!selectedEvent) {
      setError("The selected event is unavailable.");
      return;
    }

    setChecking(true);
    setError("");
    setNotice("");
    try {
      await changeActiveContext({
        workspaceId: selectedEvent.workspaceId,
        eventId: selectedEventId,
      });
      const result = await checkInTicket(code.trim(), selectedEventId);
      setNotice(
        `Admitted booking ${result.reference} at ${new Date(result.checkedInAt).toLocaleString()}.`,
      );
      setCode("");
    } catch (checkinError) {
      if (checkinError.code === "DUPLICATE") {
        setError(
          `Duplicate scan. This ticket was first used at ${new Date(checkinError.details?.checkedInAt).toLocaleString()}.`,
        );
      } else if (checkinError.code === "INVALID") {
        setError("Invalid, cancelled, or refunded ticket.");
      } else if (checkinError.code === "WRONG_EVENT") {
        setError("This ticket belongs to a different event.");
      } else if (checkinError.code === "FORBIDDEN" || checkinError.status === 403) {
        setError("Staff or organizer access to this event is required.");
      } else {
        setError(checkinError.message);
      }
    } finally {
      setChecking(false);
    }
  }

  const canSelectEvents = eventOptions.length > 0;

  return (
    <Stack spacing={3} sx={{ py: { xs: 2, md: 5 } }}>
      <Box>
        <Typography variant="h3" component="h1">Staff check-in</Typography>
        <Typography color="text.secondary">
          Select an event, scan a ticket QR code, or paste its token.
        </Typography>
      </Box>

      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}

      {!canSelectEvents && (
        <Alert severity="warning">
          No event-scoped staff membership or organizer event is available. Select an event from
          your workspace or ask an owner/co-organizer to grant staff access.
        </Alert>
      )}

      <Paper component="form" onSubmit={submitCheckin} sx={{ maxWidth: 720, p: { xs: 2, md: 3 } }}>
        <Stack spacing={2}>
          {canSelectEvents ? (
            <FormControl>
              <InputLabel id="checkin-event-label">Event</InputLabel>
              <Select
                labelId="checkin-event-label"
                label="Event"
                value={selectedEventId}
                onChange={(event) => setSelectedEventId(event.target.value)}
              >
                {eventOptions.map((option) => (
                  <MenuItem key={option.id} value={option.id}>
                    {option.title} — {option.id}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          ) : (
            <TextField
              label="Event ID"
              value={selectedEventId}
              onChange={(event) => setSelectedEventId(event.target.value)}
              required
              helperText="Enter the event ID if no event membership is available."
            />
          )}

          <TextField
            label="Short ticket ID or full ticket code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            multiline
            minRows={3}
            required
            placeholder="Enter the 8-character check-in ID or paste the full QR code"
          />

          <Box
            component="video"
            ref={videoRef}
            muted
            playsInline
            sx={{
              display: scanning ? "block" : "none",
              maxHeight: 320,
              width: "100%",
            }}
          />

          <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
            <Button type="submit" variant="contained" disabled={checking || !code.trim()}>
              {checking ? "Checking…" : "Check in ticket"}
            </Button>
            {scanning ? (
              <Button type="button" color="inherit" onClick={stopScanning}>
                Stop camera
              </Button>
            ) : (
              <Button type="button" variant="outlined" onClick={startScanning}>
                Scan with camera
              </Button>
            )}
          </Stack>
        </Stack>
      </Paper>
    </Stack>
  );
}
