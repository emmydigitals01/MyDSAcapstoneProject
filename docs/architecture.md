# Build 3 Architecture

## Layers

```mermaid
flowchart TD
    Routes[Routes] --> Services[Services]
    Services --> Rules[Domain rules]
    Services --> Repositories[Repositories]
    Rules --> Rules
    Repositories --> Rules
```

**Routes:** May parse HTTP input and format HTTP responses; may not implement business rules or directly access repositories.

**Services:** May coordinate use cases and call domain rules and repositories; may not handle HTTP or format responses.

**Domain rules:** May enforce ticketing state and booking invariants; may not depend on HTTP, databases, or UI code.

**Repositories:** May store and retrieve domain data; may not decide business policy or call upward to routes or services.

## Data model

```mermaid
erDiagram
    USER ||--o{ BOOKING : creates
    EVENT ||--|{ TICKET_TIER : has
    EVENT ||--o{ BOOKING : receives
    TICKET_TIER ||--o{ BOOKING : contains

    USER {
        string id PK
        string name
    }
    EVENT {
        string id PK
        string title
        string city
        string venue
        string date
        boolean published
    }
    TICKET_TIER {
        string id PK
        string eventId FK
        string name
        integer priceCents
        integer capacity
        integer seatsLeft
    }
    BOOKING {
        string id PK
        string eventId FK
        string tierId FK
        string userId FK
        integer quantity
        integer totalCents
        string status
        string reference
    }
```

## Booking life cycle

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> paid
    pending --> cancelled
    paid --> checked_in
    paid --> refunded
    paid --> cancelled
    cancelled --> [*]
    refunded --> [*]
    checked_in --> [*]
```
