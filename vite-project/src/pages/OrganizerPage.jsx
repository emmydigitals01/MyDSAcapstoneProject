import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useAuth } from "../auth/AuthContext.js";
import {
  addEventTier,
  createOrganizerEvent,
  listEventAttendees,
  listWorkspaceEvents,
  publishOrganizerEvent,
  unpublishOrganizerEvent,
} from "../lib/api.js";
import { formatDate, formatMoney } from "../lib/format.js";

function readableRole(role) {
  return role.replaceAll("_", " ");
}

export default function OrganizerPage() {
  const { user, session, workspaces, switchContext } = useAuth();
  const activeMembership = useMemo(
    () => workspaces.find((membership) =>
      membership.workspaceId === session?.activeWorkspaceId &&
      membership.eventId === session?.activeEventId,
    ) ?? workspaces[0] ?? null,
    [workspaces, session],
  );
  const isOrganizer = activeMembership?.eventId === null &&
    ["owner", "co_organizer"].includes(activeMembership?.role);

  const [events, setEvents] = useState([]);
  const [attendeeRecords, setAttendeeRecords] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyEventId, setBusyEventId] = useState(null);

  const loadEvents = useCallback(async () => {
    if (!isOrganizer || !activeMembership) return;
    setLoading(true);
    setError("");
    try {
      const nextEvents = await listWorkspaceEvents(activeMembership.id);
      setEvents(nextEvents);
      const rosterResults = await Promise.all(nextEvents.map(async (organizerEvent) => {
        try {
          return [organizerEvent.id, await listEventAttendees(organizerEvent.id)];
        } catch {
          return [organizerEvent.id, null];
        }
      }));
      setAttendeeRecords(Object.fromEntries(rosterResults));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [activeMembership, isOrganizer]);

  useEffect(() => {
    if (!isOrganizer) return undefined;
    let active = true;
    listWorkspaceEvents(activeMembership.id).then(
      async (nextEvents) => {
        if (!active) return;
        setEvents(nextEvents);
        const rosterResults = await Promise.all(nextEvents.map(async (organizerEvent) => {
          try {
            return [organizerEvent.id, await listEventAttendees(organizerEvent.id)];
          } catch {
            return [organizerEvent.id, null];
          }
        }));
        if (active) setAttendeeRecords(Object.fromEntries(rosterResults));
      },
      (requestError) => {
        if (active) setError(requestError.message);
      },
    );
    return () => {
      active = false;
    };
  }, [activeMembership, isOrganizer]);

  async function changeWorkspace(event) {
    const membership = workspaces.find((item) => item.membershipId === event.target.value);
    if (!membership) return;
    setError("");
    setNotice("");
    try {
      await switchContext({
        workspaceId: membership.id,
        eventId: membership.eventId,
      });
      setEvents([]);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function createEvent(event) {
    event.preventDefault();
    if (!activeMembership) return;
    setCreating(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await createOrganizerEvent(activeMembership.id, {
        title: data.get("title"),
        city: data.get("city"),
        venue: data.get("venue"),
        date: data.get("date"),
      });
      form.reset();
      setNotice("Draft event created.");
      await loadEvents();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setCreating(false);
    }
  }

  async function addTier(event, organizerEvent) {
    event.preventDefault();
    setBusyEventId(organizerEvent.id);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const priceCents = Math.round(Number(data.get("price")) * 100);
      await addEventTier(organizerEvent.id, {
        name: data.get("name"),
        priceCents,
        capacity: Number(data.get("capacity")),
      });
      form.reset();
      setNotice(`Ticket tier added to ${organizerEvent.title}.`);
      await loadEvents();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyEventId(null);
    }
  }

  async function setPublished(organizerEvent, published) {
    setBusyEventId(organizerEvent.id);
    setError("");
    setNotice("");
    try {
      if (published) {
        await publishOrganizerEvent(organizerEvent.id);
        setNotice(`${organizerEvent.title} is now published.`);
      } else {
        await unpublishOrganizerEvent(organizerEvent.id);
        setNotice(`${organizerEvent.title} is now unpublished.`);
      }
      await loadEvents();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyEventId(null);
    }
  }

  if (!activeMembership) {
    return (
      <Alert severity="info">
        This account has no workspace access. Join or create a workspace first.
      </Alert>
    );
  }

  if (!isOrganizer) {
    return (
      <Stack spacing={2} sx={{ py: 3 }}>
        <Typography variant="h4">Organizer dashboard</Typography>
        <Alert severity="warning">
          Select an owner or co-organizer workspace context. Event-only staff access is not sufficient
          to manage workspace events.
        </Alert>
        <FormControl>
          <InputLabel id="organizer-context-label">Workspace / event</InputLabel>
          <Select
            labelId="organizer-context-label"
            label="Workspace / event"
            value={activeMembership.membershipId}
            onChange={changeWorkspace}
          >
            {workspaces.map((membership) => (
              <MenuItem key={membership.membershipId} value={membership.membershipId}>
                {membership.name} — {readableRole(membership.role)}
                {membership.eventId ? ` · event ${membership.eventId}` : ""}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Stack>
    );
  }

  return (
    <Stack spacing={3} sx={{ py: { xs: 2, md: 4 } }}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={2}
        sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
      >
        <Box>
          <Typography variant="h3" component="h1">Organizer dashboard</Typography>
          <Typography color="text.secondary">
            {activeMembership.name} · {readableRole(activeMembership.role)}
          </Typography>
        </Box>
        <FormControl sx={{ minWidth: { sm: 280 } }}>
          <InputLabel id="organizer-context-label">Workspace / event</InputLabel>
          <Select
            labelId="organizer-context-label"
            label="Workspace / event"
            value={activeMembership.membershipId}
            onChange={changeWorkspace}
          >
            {workspaces.map((membership) => (
              <MenuItem key={membership.membershipId} value={membership.membershipId}>
                {membership.name} — {readableRole(membership.role)}
                {membership.eventId ? ` · event ${membership.eventId}` : ""}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}

      <Paper component="form" onSubmit={createEvent} sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Typography variant="h5" component="h2">Create a draft event</Typography>
          <Typography color="text.secondary">
            Signed in as {user.username}. The event will belong to {activeMembership.name}.
          </Typography>
          <Box sx={{
            display: "grid",
            gap: 2,
            gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
          }}>
            <TextField name="title" label="Event title" required />
            <TextField name="city" label="City" required />
            <TextField name="venue" label="Venue" required />
            <TextField
              name="date"
              label="Date"
              type="date"
              required
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Box>
          <Button type="submit" variant="contained" disabled={creating} sx={{ alignSelf: "flex-start" }}>
            {creating ? "Creating…" : "Create draft"}
          </Button>
        </Stack>
      </Paper>

      <Box>
        <Typography variant="h5" component="h2" gutterBottom>
          Workspace events
        </Typography>
        {loading ? (
          <Stack spacing={2} sx={{ alignItems: "center", py: 5 }}>
            <CircularProgress aria-label="Loading workspace events" />
            <Typography color="text.secondary">Loading drafts and published events…</Typography>
          </Stack>
        ) : events.length === 0 ? (
          <Alert severity="info">This workspace has no events yet.</Alert>
        ) : (
          <Stack spacing={2}>
            {events.map((organizerEvent) => (
              <Card key={organizerEvent.id} variant="outlined">
                <CardContent>
                  <Stack spacing={2}>
                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      spacing={1}
                      sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
                    >
                      <Box>
                        <Typography variant="h5" component="h3">
                          {organizerEvent.title}
                        </Typography>
                        <Typography color="text.secondary">
                          {formatDate(organizerEvent.date)} · {organizerEvent.city} · {organizerEvent.venue}
                        </Typography>
                      </Box>
                      <Chip
                        color={organizerEvent.published ? "success" : "default"}
                        label={organizerEvent.published ? "Published" : "Draft"}
                      />
                    </Stack>

                    <Divider />

                    <Typography variant="h6">Ticket tiers</Typography>
                    {organizerEvent.tiers?.length ? (
                      <Stack
                        direction={{ xs: "column", sm: "row" }}
                        spacing={1}
                        sx={{ flexWrap: "wrap" }}
                      >
                        {organizerEvent.tiers.map((tier) => (
                          <Chip
                            key={tier.id}
                            label={`${tier.name}: ${formatMoney(tier.priceCents)} · ${tier.seatsLeft}/${tier.capacity} seats`}
                            variant="outlined"
                          />
                        ))}
                      </Stack>
                    ) : (
                      <Alert severity="info">
                        Add at least one ticket tier before publishing this event.
                      </Alert>
                    )}

                    <Box>
                      <Typography variant="h6" gutterBottom>
                        Attendee and booking record
                      </Typography>
                      {attendeeRecords[organizerEvent.id] === undefined ? (
                        <Typography color="text.secondary">Loading attendee records…</Typography>
                      ) : attendeeRecords[organizerEvent.id] === null ? (
                        <Alert severity="warning">
                          The attendee record could not be loaded for this event.
                        </Alert>
                      ) : attendeeRecords[organizerEvent.id].length === 0 ? (
                        <Alert severity="info">No bookings have been made for this event.</Alert>
                      ) : (
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small">
                            <TableHead>
                              <TableRow>
                                <TableCell>Short ID</TableCell>
                                <TableCell>Name</TableCell>
                                <TableCell>Username</TableCell>
                                <TableCell>Email</TableCell>
                                <TableCell>Tier</TableCell>
                                <TableCell>Tickets</TableCell>
                                <TableCell>Status</TableCell>
                                <TableCell>Checked in</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {attendeeRecords[organizerEvent.id].map((record) => (
                                <TableRow key={record.reference}>
                                  <TableCell>{record.shortId}</TableCell>
                                  <TableCell>{record.attendee?.name ?? "Unknown"}</TableCell>
                                  <TableCell>{record.attendee?.username ?? "—"}</TableCell>
                                  <TableCell>{record.attendee?.email ?? "—"}</TableCell>
                                  <TableCell>{record.tier?.name ?? "—"}</TableCell>
                                  <TableCell>{record.quantity}</TableCell>
                                  <TableCell>{record.status}</TableCell>
                                  <TableCell>
                                    {record.checkedInAt
                                      ? new Date(record.checkedInAt).toLocaleString()
                                      : "Not checked in"}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      )}
                    </Box>

                    <Paper
                      component="form"
                      variant="outlined"
                      onSubmit={(event) => addTier(event, organizerEvent)}
                      sx={{ p: 2 }}
                    >
                      <Stack spacing={2}>
                        <Typography variant="subtitle1">Add ticket tier</Typography>
                        <Box sx={{
                          display: "grid",
                          gap: 2,
                          gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" },
                        }}>
                          <TextField name="name" label="Tier name" required />
                          <TextField
                            name="price"
                            label="Price (NGN)"
                            type="number"
                            required
                            slotProps={{ htmlInput: { min: 0, step: 0.01 } }}
                          />
                          <TextField
                            name="capacity"
                            label="Capacity"
                            type="number"
                            required
                            slotProps={{ htmlInput: { min: 1, step: 1 } }}
                          />
                        </Box>
                        <Button
                          type="submit"
                          variant="outlined"
                          disabled={busyEventId === organizerEvent.id}
                          sx={{ alignSelf: "flex-start" }}
                        >
                          {busyEventId === organizerEvent.id ? "Saving…" : "Add tier"}
                        </Button>
                      </Stack>
                    </Paper>

                    <Stack direction="row" spacing={1}>
                      {organizerEvent.published ? (
                        <Button
                          color="warning"
                          variant="outlined"
                          onClick={() => setPublished(organizerEvent, false)}
                          disabled={busyEventId === organizerEvent.id}
                        >
                          Unpublish
                        </Button>
                      ) : (
                        <Button
                          variant="contained"
                          onClick={() => setPublished(organizerEvent, true)}
                          disabled={
                            busyEventId === organizerEvent.id ||
                            !organizerEvent.tiers?.length
                          }
                        >
                          Publish
                        </Button>
                      )}
                    </Stack>
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>
        )}
      </Box>
    </Stack>
  );
}
