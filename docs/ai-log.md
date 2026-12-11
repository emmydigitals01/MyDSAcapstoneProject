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

