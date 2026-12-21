# Event Ticketing Capstone

The project contains a Node ES-module API and a React/Vite web client.

## Requirements

- Node.js 22 or newer
- Separate login and ticket-token secrets of at least 32 characters

## Local development

1. Copy `.env.example` to `.env`.
2. Set `TOKEN_SECRET` and `TICKET_TOKEN_SECRET` to different random values.
3. Install and start the API:

   ```sh
   npm install
   npm start
   ```

4. In another terminal:

   ```sh
   cd vite-project
   npm install
   npm run dev
   ```

The Vite server proxies `/api` requests to `http://localhost:3000` unless `API_PROXY_TARGET` is changed.

## Production build

Build the React client and start the Node server with `PUBLIC_DIR` set to the built client:

```sh
npm install
npm run build:ui
PUBLIC_DIR=vite-project/dist \
TOKEN_SECRET=replace-with-a-random-secret \
TICKET_TOKEN_SECRET=replace-with-a-different-random-secret \
npm start
```

Windows PowerShell:

```powershell
npm install
npm run build:ui
$env:PUBLIC_DIR="vite-project/dist"
$env:TOKEN_SECRET="replace-with-a-random-secret"
$env:TICKET_TOKEN_SECRET="replace-with-a-different-random-secret"
npm start
```

The server serves the React SPA and API from the same origin. React routes are returned from `index.html`; unknown API routes still return standard JSON errors.

## Docker

```sh
docker build -t event-ticketing .
docker run --rm -p 3000:3000 \
  -e TOKEN_SECRET=replace-with-a-random-secret \
  -e TICKET_TOKEN_SECRET=replace-with-a-different-random-secret \
  event-ticketing
```

Persist `/app/data/ticketing.sqlite` with a volume or replace it with a managed database in a future deployment.

## Validation

```sh
npm run check
npm test
npm --prefix vite-project run lint
npm --prefix vite-project run build
```
