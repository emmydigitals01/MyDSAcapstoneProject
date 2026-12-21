# AI Log - Build 1

- **Prompt:** We are starting the Event Ticketing capstone in plain JavaScript (ES modules,
Node 22.13 or newer, no outside packages). It runs in the terminal only: no
server, no database. Read README.md and docs/build-1.md before you write
anything. You can also check the user-stories.md to understand the full scope

Create these files, and set "type": "module" in package.json.

1. src/domain/errors.js: a DomainError class that extends Error and carries a
   machine-readable code (for example VALIDATION, NOT_FOUND, SOLD_OUT).

2. src/domain/ids.js: newId() and newReference(). Use node:crypto, never
   Math.random. A reference is a short, readable booking code that is safe to
   read aloud.

3. src/domain/waitlistQueue.js: a first-in-first-out Queue class built as a
   linked list, with private fields. enqueue, dequeue, peek and size must all
   be fast (O(1)). Do not use array.shift().

4. src/domain/inventory.js: createStore(), createEvent, addTier, bookTickets,
   cancelBooking, findBookingByReference and joinWaitlist.
   - A booking is for 1 to 10 tickets from one tier.
   - If there are not enough seats, throw SOLD_OUT and change nothing.
   - Cancelling releases the seats. Cancelling twice is an error.
   - Find a booking by its reference in O(1) with a Map.

5. scripts/demo.js: tells the whole story. An event sells out, a booking is
   refused, two people join the waitlist, a booking is cancelled, and the next
   person in line is named.

6. scripts/benchmark-lookup.js: compares Map.get with Array.find over many
   bookings and prints both timings. Add "demo" and "benchmark" scripts to
   package.json.

Rules: money is whole cents (never decimals); validate every input and throw a
DomainError with a code; a failed booking must not change anything. When you
are done, list every file you created and any rule from this prompt that you
were unsure about.
```

## Definition of done

The Definition of done in [user-stories.md](user-stories.md) applies to every story in this build.

explain all you do as you do them

- **What came back:** Created docs, scripts and src/domain folders containing, ai-log.md, benchmack-lookup.js, demo.js, errors.js,ids.js, inventory.js, waitlistQueue.js and package.json all tested and confirmed functional

- **Review:** Nothing went wrong

### Prompt 2: 
- **What I asked: Requested detailed line by line explanation of each created file**
- **What came back: Clear explanation of each line of code and it's purpose in the full picture**
- **What was wrong (or "nothing"): nothing went wrong**



# AI Log - Build 2

- **Prompt:** Build 2: add merge sort, event publishing and summaries, pure search/filter/sort
  functions, comprehensive node:test coverage for S02-S06, and an npm test script.
- **What came back:** Added a stable merge sort, publication state and summary listing,
  pure event search functions, Build 2 tests, and a demo publication step.
- **What was wrong (or changed during review):** The initial implementation needed
  strict real-date validation, date-only "to" end-of-day handling, tie-breaking
  after primary search sorts, and explicit draft/Published summary behavior.
  

# AI Log - Build 3

- **Prompt:** 
#attachment:README.md #attachment:user-stories.md #attachment:src #attachment:src #attachment:build-3.md 
We are building Build 3 of the Event Ticketing capstone, in plain JavaScript
(ES modules, Node 22.13 or newer, no outside packages). Read README.md,
docs/user-stories.md, docs/build-3.md and everything in src/domain/ before you
write anything. Do not change what already works.

1. docs/architecture.md with three Mermaid diagrams: the layers (routes call
   services, services call rules and repositories, nothing calls upwards), the
   data model (events, ticket tiers, bookings, users) and the booking life
   cycle. Under the layer diagram, write one sentence for each layer saying
   what it may and may not do.

2. src/domain/bookingStateMachine.js: the states pending, paid, cancelled,
   refunded and checked_in as data. Allowed moves: pending to paid or
   cancelled; paid to checked_in, refunded or cancelled. cancelled, refunded
   and checked_in are final: nothing leaves them. Export canTransition and
   assertTransition, and throw a DomainError with the code INVALID_TRANSITION
   for an illegal move.

3. A tiny router in src/http/router.js (method plus path, with :params) and a
   server in src/http/app.js built on node:http only.
   - GET /health returns {"status":"ok"}.
   - Unknown /api paths return a JSON 404. Bad JSON returns a JSON 400.
   - Every error has the same shape: {"error":{"code","message"}}.
   - Serve files from public/ and never allow a path to escape that folder.

4. src/server.js and src/config.js. The port comes from the PORT environment
   variable, default 3000. Add a "start" script to package.json.

5. Tests with node:test: every allowed and every illegal booking move, the
   router, and one real HTTP request to /health.

Rules: a stack trace must never reach the client; business rules do not live
in route handlers. When you are done, list every file you changed and any rule
from this prompt that you were unsure about.
```

## Definition of done

The Definition of done in [user-stories.md](user-stories.md) applies to every story in this build.

[All milestones](milestones.md) · [Build 2](build-2.md) · [Build 4](build-4.md)

- **What came back:** Added Mermaid architecture documentation, explicit booking transitions,
  a parameter-aware router, a Node HTTP server, configuration, static file serving, and tests.
- **What was wrong (or "nothing"):** Nothing 

# AI Log - Build 4

- **Prompt:** #attachment:README.md #attachment:user-stories.md #attachment:architecture.md #attachment:src #attachment:build-4.md 

We are building Build 4 of the Event Ticketing capstone, in plain JavaScript
(ES modules, Node 22.13 or newer, no outside packages). Read README.md,
docs/user-stories.md, docs/build-4.md, docs/architecture.md and everything in
src/ before you write anything. Follow the layer rules in the architecture doc.

Build a working REST API that keeps its data in memory.

1. src/repositories/memory.js: a repository with async methods for events,
   tiers and bookings. Services receive the repository as an argument; they do
   not import it.

2. src/services/eventService.js and bookingService.js. All business rules live
   here. Reuse the rules from src/domain/ (the state machine, search and
   sorting). Do not copy them.

3. src/lib/mockPaymentGateway.js: an async charge() that returns success, or a
   decline when asked. It never sees a card number.

4. Routes, with the same error shape as /health:
   - POST /api/events and POST /api/events/:id/tiers
   - POST /api/events/:id/publish
   - GET /api/events (search, filter and sort through query parameters)
   - POST /api/bookings (book tickets from a tier)
   - POST /api/bookings/:reference/pay (success, or PAYMENT_DECLINED)
   - POST /api/bookings/:reference/cancel (unpaid bookings only for now)
   Until Build 7, the caller identifies themselves with an x-user-id header.

5. docs/api-examples.md: one curl example for every call, in the order
   create, publish, book, pay.

6. API tests with node:test that start the real server on a free port.

Rules: money is whole cents; a declined card leaves the booking pending; a
booking can only be paid by the person who made it. Keep it simple. Do not add
locks or transactions yet. When you are done, list every file you changed and
any rule from this prompt that you were unsure about.
```

## Definition of done

The Definition of done in [user-stories.md](user-stories.md) applies to every story in this build.

[All milestones](milestones.md) · [Build 3](build-3.md) · [Build 5](build-5.md)

- **What came back:** Added a memory repository and service classes/functions, reused
  domain search/sorting/state rules, registered all Build 4 routes, and added API curl
  examples and real-server tests.
- **What was wrong (or changed during review):** Nothing 

# AI Log - Build 5

- **Prompt:** Add SQLite schema and connection, a persistent repository matching the
  memory repository, an idempotent seed script, and a 50-request oversell reproduction.
- **What came back:** Added parameterized SQLite repository operations, server wiring to a
  persistent database, seed and oversell scripts, and persistence/constraint tests.
- **What was wrong (or changed during review):** This is the reproduction stage from
  Build 5 Prompt 1. The booking race is intentionally not fixed yet; the demo shows
  50 accepted bookings for one remaining seat.

## Prompt 2: fix overselling

- **Prompt:** Reserve seats with one conditional atomic SQLite update, reject attempts
  with no changed rows as `SOLD_OUT`, and add a 50-request concurrency test.
- **What came back:** Added `reserveTierSeats()` to the repositories, updated the booking
  service to rely on its result, and added `test/oversell.test.js`.
- **What was wrong (or changed during review):** The atomic update and concurrency test
  passed; the demo now reports one success and 49 `SOLD_OUT` results.

# AI Log - Build 6

- **Prompt:** Build the Build 6 plain HTML, CSS and JavaScript frontend on mock data,
  including search, filters, sorting, event tiers, quantity limits, checkout countdown,
  sold-out states and declined mock-card retries.
- **What came back:** Added the two website pages, DOM helper, mock API and data,
  page modules, responsive styles, and focused Build 6 tests.
- **What was wrong (or changed during review):** The initial event-page draft needed
  to replace checkout content safely, disable payment after a hold expires, and keep
  every label tied to a form control. Those checkout and expiry details were corrected
  before validation.

# AI Log - Build 7

- **Prompt:** Build login and roles with scrypt password hashing, HS256 bearer tokens,
  server-side authorization, real fetch-based frontend pages, and Build 7 tests.
- **What came back:** Added password and token libraries, auth service and routes,
  bearer guards, repository user support, protected booking and organizer operations,
  login, tickets and organizer pages, and a connected fetch API.
- **What was wrong (or changed during review):** Existing Build 4 HTTP tests still
  sent `x-user-id` headers, so they were updated to signup and use bearer tokens.
  The first review also caught a test fixture reference mismatch and configuration
  shape compatibility, which were corrected before final validation.

# AI Log - Build 8

- **Prompt:** Add a controllable clock, exact refund tiers, once-only paid cancellation,
  expiring waitlist seat offers, unpaid-hold maintenance, API/UI flows, and focused
  Build 8 tests.
- **What came back:** Added the refund policy and clock, memory/SQLite compare-and-set
  status transitions, waitlist persistence and offer/expiry handling, a scheduled
  maintenance job, refund quote and waitlist routes, frontend controls, and Build 8
  boundary and integration tests.
- **What was wrong (or changed during review):** The first test run found that restored
  memory-repository seats were not reflected in `seatsLeft`, and pending cancellation
  was missing its state-machine assertion. Those were corrected. A SQLite review also
  caught an offer record being deleted with its waitlist entry; the offer now remains
  available so an expired acceptance returns `OFFER_EXPIRED`. The complete test suite
  passes (45 tests).

# AI Log - Build 9

- **Prompt:** Add separate signed ticket tokens, QR tickets, staff-only check-in,
  atomic duplicate prevention, security headers, per-IP rate limits, CI, and a
  security checklist.
- **What came back:** Added the HMAC ticket-token library, authenticated QR endpoint
  and browser adapter, staff check-in page and service, an atomic SQLite status
  update, memory-repository support, security headers, login/check-in rate limits,
  `.env.example`, secret ignores, CI, and Build 9 tests.
- **What was wrong (or changed during review):** The repository did not contain the
  referenced QR encoder or browser bundle. After clarification, the installed
  `qrcode` package generates the image through an authenticated API and the
  `public/js/qr.js` adapter displays it. The first check-in flow read booking status
  before attempting its update; review moved the admission decision into one
  conditional `UPDATE` and only reads afterward to explain a rejected scan. All 52
  tests pass.
