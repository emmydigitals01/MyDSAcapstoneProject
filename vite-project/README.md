# Event Hub React client

## Development

1. Start the Node API from the repository root with `npm start`.
2. Copy `.env.example` to `.env` if the API is not listening on `http://localhost:3000`; set `API_PROXY_TARGET` to its origin.
3. Run `npm install` and `npm run dev` in this directory.

The Vite development server proxies `/api` requests to the configured backend. `VITE_API_BASE_URL` can be set for deployments where the API is served from a same-origin path or configured public base URL.

## Account access

Public registration creates an attendee-capable account and its personal owner workspace. It does not accept a role field. Workspace and event collaborator access is granted through expiring, single-use invitation links. Sessions are short-lived bearer tokens and are revocable by signing out or revoking the active membership.

Run `npm run lint` and `npm run build` before submitting changes.

## Production

Build this app with `npm run build`, then start the Node API from the repository root with `PUBLIC_DIR=vite-project/dist`. The API will serve `index.html` for React routes and keep `/api` routes as JSON endpoints. Set `VITE_API_BASE_URL` only when the React client and API use different origins.
