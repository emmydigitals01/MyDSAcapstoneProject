# Build 4 API Examples

The examples use `x-user-id: organizer-1` for organizer calls and `x-user-id: attendee-1` for attendee calls.

## 1. Create an event

```sh
curl -X POST http://localhost:3000/api/events \
  -H "Content-Type: application/json" \
  -H "x-user-id: organizer-1" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Tech Centre","date":"2026-12-05"}'
```

Save the returned event `id`.

## 2. Add a ticket tier

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/tiers \
  -H "Content-Type: application/json" \
  -H "x-user-id: organizer-1" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

Save the returned tier `id`.

## 3. Publish the event

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/publish \
  -H "x-user-id: organizer-1"
```

## 4. Search published events

```sh
curl "http://localhost:3000/api/events?q=lagos&city=lagos&maxPriceCents=500000&sort=price"
```

## 5. Book tickets

```sh
curl -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -H "x-user-id: attendee-1" \
  -d '{"eventId":"EVENT_ID","tierId":"TIER_ID","quantity":2}'
```

Save the returned booking `reference`.

## 6. Pay for the booking

```sh
curl -X POST http://localhost:3000/api/bookings/BOOKING_REFERENCE/pay \
  -H "Content-Type: application/json" \
  -H "x-user-id: attendee-1" \
  -d '{"decline":false}'
```

## 7. Cancel an unpaid booking

```sh
curl -X POST http://localhost:3000/api/bookings/BOOKING_REFERENCE/cancel \
  -H "x-user-id: attendee-1"
```
