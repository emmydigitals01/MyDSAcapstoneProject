import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { useEvents } from "./hooks/useEvents.js";
import { formatDate, formatMoney } from "./lib/format.js";

const EMPTY_FILTERS = {
  q: "",
  city: "",
  from: "",
  to: "",
  maxPrice: "",
  onlyAvailable: false,
  sort: "date",
};

function toCriteria(filters) {
  const criteria = {
    q: filters.q.trim(),
    city: filters.city.trim(),
    from: filters.from,
    to: filters.to,
    onlyAvailable: filters.onlyAvailable,
    sort: filters.sort,
  };
  if (filters.maxPrice !== "") {
    criteria.maxPriceCents = Math.round(Number(filters.maxPrice) * 100);
  }
  return criteria;
}

function eventAvailability(event) {
  return (event.tiers ?? []).reduce(
    (total, tier) => total + (Number.isFinite(tier.seatsLeft) ? tier.seatsLeft : 0),
    0,
  );
}

function startingPrice(event) {
  const prices = (event.tiers ?? [])
    .map((tier) => tier.priceCents)
    .filter(Number.isInteger);
  return prices.length ? Math.min(...prices) : null;
}

function EventCard({ event }) {
  const remaining = eventAvailability(event);
  const price = startingPrice(event);

  return (
    <Card
      component={RouterLink}
      to={`/events/${encodeURIComponent(event.id)}`}
      sx={{
        color: "inherit",
        display: "flex",
        flexDirection: "column",
        minHeight: 220,
        textDecoration: "none",
        transition: "transform 140ms ease, box-shadow 140ms ease",
        "&:hover": { boxShadow: 5, transform: "translateY(-2px)" },
        "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main" },
      }}
    >
      <CardContent sx={{ display: "flex", flex: 1, flexDirection: "column", gap: 1.5 }}>
        <Stack
          direction="row"
          gap={1}
          sx={{ alignItems: "flex-start", justifyContent: "space-between" }}
        >
          <Typography variant="h6" component="h2">{event.title}</Typography>
          <Chip
            size="small"
            color={remaining > 0 ? "success" : "default"}
            label={remaining > 0 ? `${remaining} available` : "Sold out"}
          />
        </Stack>
        <Typography color="text.secondary">
          {formatDate(event.date)} · {event.city}
        </Typography>
        <Typography color="text.secondary">{event.venue}</Typography>
        <Typography sx={{ fontWeight: 700, mt: "auto", pt: 1 }}>
          {price === null ? "Tickets unavailable" : `From ${formatMoney(price)}`}
        </Typography>
      </CardContent>
    </Card>
  );
}

export default function Home() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(EMPTY_FILTERS);
  const { events, loading, error, refetch } = useEvents(toCriteria(appliedFilters));

  function updateFilter(event) {
    const { name, value, checked, type } = event.target;
    setFilters((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  function applyFilters(event) {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    setAppliedFilters({ ...filters });
  }

  function clearFilters() {
    setFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
  }

  return (
    <Stack spacing={4} sx={{ py: { xs: 2, md: 5 } }}>
      <Box sx={{ maxWidth: 720 }}>
        <Typography variant="h3" component="h1" gutterBottom>
          Find your next event
        </Typography>
        <Typography color="text.secondary" variant="h6">
          Explore upcoming events, compare ticket prices, and check availability.
        </Typography>
      </Box>

      <Box
        component="form"
        onSubmit={applyFilters}
        sx={{
          bgcolor: "background.paper",
          border: 1,
          borderColor: "divider",
          borderRadius: 3,
          p: { xs: 2, md: 3 },
        }}
      >
        <Stack spacing={2}>
          <Typography variant="h5" component="h2">Search and filter</Typography>
          <Box sx={{
            display: "grid",
            gap: 2,
            gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
          }}>
            <TextField
              name="q"
              label="Event or venue"
              value={filters.q}
              onChange={updateFilter}
            />
            <TextField
              name="city"
              label="City"
              value={filters.city}
              onChange={updateFilter}
            />
            <TextField
              name="from"
              label="From"
              type="date"
              value={filters.from}
              onChange={updateFilter}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              name="to"
              label="To"
              type="date"
              value={filters.to}
              onChange={updateFilter}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              name="maxPrice"
              label="Maximum ticket price (NGN)"
              type="number"
              value={filters.maxPrice}
              onChange={updateFilter}
              slotProps={{ htmlInput: { min: 0, step: 0.01 } }}
            />
            <FormControl>
              <InputLabel id="event-sort-label">Sort by</InputLabel>
              <Select
                labelId="event-sort-label"
                name="sort"
                label="Sort by"
                value={filters.sort}
                onChange={updateFilter}
              >
                <MenuItem value="date">Date</MenuItem>
                <MenuItem value="price">Lowest price</MenuItem>
                <MenuItem value="availability">Most available</MenuItem>
              </Select>
            </FormControl>
          </Box>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            gap={1}
            sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
          >
            <FormControl>
              <Select
                name="onlyAvailable"
                value={filters.onlyAvailable ? "true" : "false"}
                onChange={(event) => {
                  setFilters((current) => ({
                    ...current,
                    onlyAvailable: event.target.value === "true",
                  }));
                }}
                inputProps={{ "aria-label": "Availability filter" }}
                variant="standard"
              >
                <MenuItem value="false">All events</MenuItem>
                <MenuItem value="true">Tickets available only</MenuItem>
              </Select>
            </FormControl>
            <Stack direction="row" gap={1}>
              <Button type="button" onClick={clearFilters}>Clear filters</Button>
              <Button type="submit" variant="contained">Search events</Button>
            </Stack>
          </Stack>
        </Stack>
      </Box>

      <Box>
        <Stack
          direction="row"
          mb={2}
          sx={{ alignItems: "baseline", justifyContent: "space-between" }}
        >
          <Typography variant="h5" component="h2">
            {loading ? "Finding events…" : `${events.length} ${events.length === 1 ? "event" : "events"}`}
          </Typography>
        </Stack>
        {loading && (
          <Stack spacing={2} sx={{ alignItems: "center", py: 6 }}>
            <CircularProgress aria-label="Loading events" />
            <Typography color="text.secondary">Loading published events…</Typography>
          </Stack>
        )}
        {error && (
          <Alert
            severity="error"
            action={<Button color="inherit" size="small" onClick={refetch}>Try again</Button>}
          >
            Could not load events: {error.message}
          </Alert>
        )}
        {!loading && !error && events.length === 0 && (
          <Alert severity="info">
            No published events match these filters. Try broadening your search.
          </Alert>
        )}
        {!loading && !error && events.length > 0 && (
          <Box sx={{
            display: "grid",
            gap: 2,
            gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(3, minmax(0, 1fr))" },
          }}>
            {events.map((event) => <EventCard key={event.id} event={event} />)}
          </Box>
        )}
      </Box>
    </Stack>
  );
}
