# Account and API Examples

These examples use bearer tokens. Public signup creates an account and a personal owner workspace; it does not accept a role. Save the returned `token` and `session.activeWorkspaceId`.

## 1. Create an account

```sh
curl -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"username":"event-owner","email":"owner@example.com","password":"replace-with-a-long-password"}'
```

## 2. Create and publish an event

Use the signup response's `token` and `session.activeWorkspaceId`.

```sh
curl -X POST http://localhost:3000/api/events \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer OWNER_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Tech Centre","date":"2027-12-05","workspaceId":"WORKSPACE_ID"}'
```

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/tiers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer OWNER_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/publish \
  -H "Authorization: Bearer OWNER_TOKEN"
```

## 3. Invite an event collaborator

The response contains a one-time token and relative accept path. The database stores only its SHA-256 hash. Share the returned link with the specified email address.

```sh
curl -X POST http://localhost:3000/api/workspaces/WORKSPACE_ID/invites \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer OWNER_TOKEN" \
  -d '{"email":"staff@example.com","role":"staff","scope":"event","eventId":"EVENT_ID"}'
```

A new user can register using the invite token. Existing users sign in with the invited email and accept the invitation:

```sh
curl -X POST http://localhost:3000/api/invites/accept \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer INVITEE_TOKEN" \
  -d '{"token":"ONE_TIME_INVITE_TOKEN"}'
```

## 4. Set an active workspace or event

Select an active membership before workspace or event operations. Event-scoped memberships require the matching event context.

```sh
curl -X POST http://localhost:3000/api/auth/context \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer STAFF_TOKEN" \
  -d '{"workspaceId":"WORKSPACE_ID","eventId":"EVENT_ID"}'
```

## 5. Manage workspace events

Owner and co-organizer members can list drafts and published events in their active workspace:

```sh
curl http://localhost:3000/api/workspaces/WORKSPACE_ID/events \
  -H "Authorization: Bearer ORGANIZER_TOKEN"
```

Create a draft, add a tier, and publish it with the existing bearer-authenticated routes:

```sh
curl -X POST http://localhost:3000/api/events \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ORGANIZER_TOKEN" \
  -d '{"workspaceId":"WORKSPACE_ID","title":"Lagos Tech Meetup","city":"Lagos","venue":"Tech Centre","date":"2027-12-05"}'
```

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/tiers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ORGANIZER_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/publish \
  -H "Authorization: Bearer ORGANIZER_TOKEN"
```

## 6. Browse, book, and pay

```sh
curl "http://localhost:3000/api/events?q=lagos&city=lagos&maxPriceCents=500000&sort=price"
```

```sh
curl -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ATTENDEE_TOKEN" \
  -d '{"eventId":"EVENT_ID","tierId":"TIER_ID","quantity":2}'
```

The booking response includes `createdAt`, `holdDurationMs`, and `serverNow`. Use those values to display the hold countdown; advance from the server time with a monotonic browser timer rather than relying on the user's system clock.
Pending bookings returned by `GET /api/bookings` include the same timing fields. Waitlist offers returned by `GET /api/waitlist/offers` include `serverNow` for their expiry countdown.

```sh
curl -X POST http://localhost:3000/api/bookings/BOOKING_REFERENCE/pay \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ATTENDEE_TOKEN" \
  -d '{"decline":false}'
```

```sh
curl http://localhost:3000/api/bookings \
  -H "Authorization: Bearer ATTENDEE_TOKEN"
```

```sh
curl http://localhost:3000/api/bookings/BOOKING_REFERENCE/ticket-qr \
  -H "Authorization: Bearer ATTENDEE_TOKEN"
```

For sold-out ticket tiers, join the waitlist and then list/accept offers:

```sh
curl -X POST http://localhost:3000/api/waitlist \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ATTENDEE_TOKEN" \
  -d '{"eventId":"EVENT_ID","tierId":"TIER_ID"}'
```

```sh
curl http://localhost:3000/api/waitlist/offers \
  -H "Authorization: Bearer ATTENDEE_TOKEN"
```

```sh
curl -X POST http://localhost:3000/api/waitlist/offers/OFFER_ID/accept \
  -H "Authorization: Bearer ATTENDEE_TOKEN"
```

Attendee access is a base capability of every active account. Workspace and event roles are resolved from active, non-expired memberships and are never accepted from signup input.

## 7. Staff check-in

Before validating a ticket, select the matching workspace and event context:

```sh
curl -X POST http://localhost:3000/api/auth/context \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer STAFF_TOKEN" \
  -d '{"workspaceId":"WORKSPACE_ID","eventId":"EVENT_ID"}'
```

Then submit the code encoded by the paid ticket QR:

```sh
curl -X POST http://localhost:3000/api/checkin \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer STAFF_TOKEN" \
  -d '{"eventId":"EVENT_ID","code":"SIGNED_TICKET_TOKEN"}'
```

Staff can also submit the booking's 8-character short check-in ID, shown on the ticket page and in the booking record:

```sh
curl -X POST http://localhost:3000/api/checkin \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer STAFF_TOKEN" \
  -d '{"eventId":"EVENT_ID","code":"SHORT_ID"}'
```

Owner and co-organizer accounts can retrieve the attendee/booking roster for an event:

```sh
curl http://localhost:3000/api/events/EVENT_ID/attendees \
  -H "Authorization: Bearer ORGANIZER_TOKEN"
```

The route returns `INVALID` for forged or invalid tickets, `WRONG_EVENT` for a ticket issued to another event,
and `DUPLICATE` with the original `checkedInAt` time for a repeat scan.
