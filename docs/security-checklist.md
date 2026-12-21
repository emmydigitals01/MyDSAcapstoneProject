# Security checklist

- [ ] Keep `.env` out of Git. Set `TOKEN_SECRET` and `TICKET_TOKEN_SECRET` to
  separate, randomly generated values of at least 32 characters.
- [ ] Ticket QR codes contain only a signed booking reference and issue time;
  names and email addresses stay out of the token.
- [ ] Check-in requires a staff bearer token and the event ID being checked.
- [ ] Check-in accepts only paid bookings and uses one conditional database
  update, so concurrent scans admit at most one staff member.
- [ ] Login and check-in attempts are rate-limited per remote IP address.
- [ ] Responses set a restrictive Content-Security-Policy, disable MIME
  sniffing, and restrict referrer information.
- [ ] Run the test suite with `npm test` locally and through the GitHub Actions
  workflow before merging.
- [ ] Run `npm run lint:ui` and `npm run build:ui` before deployment.
- [ ] Set `PUBLIC_DIR=vite-project/dist` only after building the React client.
- [ ] Deploy behind HTTPS and rotate both signing secrets if either is exposed.
