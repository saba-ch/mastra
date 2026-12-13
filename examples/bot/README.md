# Bot example

A Mastra server with one bot, General (id `general`), and a web app for its channel. People post in the channel, the bot answers, and a job becomes a task worked in its own thread and Docker sandbox. The web app shows the channel as Studio's **Bots** view does, with sign-in.

## Requirements

- Node.js 22.18 or later
- PostgreSQL
- Docker, for the task sandboxes
- An [AI Gateway](https://vercel.com/ai-gateway) key

## Run it

```bash
cp .env.example .env
pnpm install
pnpm dev
```

Fill in `.env` first:

| Variable             | What it does                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | The Postgres database for Mastra, the bot's channel and the accounts                         |
| `AI_GATEWAY_API_KEY` | The model key                                                                                |
| `BETTER_AUTH_SECRET` | Turns on sign-in. Generate one with `openssl rand -base64 32`. Leave it empty to run without |
| `DISABLE_SIGN_UP`    | `true` closes sign-up                                                                        |

`pnpm dev` starts the Mastra server with Studio on `http://localhost:4111` and the web app on `http://localhost:4112`. Open either one, create an account and post in General.

## Sign-in

With `BETTER_AUTH_SECRET` set, people sign in with an email and a password, using [Better Auth](https://mastra.ai/integrations/auth/better-auth) through `@mastra/auth-better-auth`. The accounts live in the same Postgres database; the tables are created at start. Every route that returns data, including the bot's channel and its live feed, needs a signed-in user. A post is from the person who wrote it, under their name. Both Studio and the web app have a sign-in page.

Without `BETTER_AUTH_SECRET`, there is no sign-in and everyone is one local person, `user`.

### Close sign-up

Set `DISABLE_SIGN_UP=true` and restart. The sign-in pages stop offering **Create an account**, and the server refuses sign-ups. Create an account from the command line instead:

```bash
PASSWORD='a password' pnpm create-account ada@acme.dev ada
```

It reads `.env` and adds the account to the database directly.

### Studio and the licence

Studio's sign-in page needs a Mastra Enterprise licence in production. It works without one under `mastra dev`. A server started with `mastra start` and no licence shows Studio's **Authentication Required** page instead. The web app's sign-in works either way.

## The web app

The app in `web/` is a Vite React app built on `@mastra/react` (`useBotChat`, `useBotTasks` and the sign-in hooks) and the Bots components of `@mastra/playground-ui`. It calls the server at its own address, under `/api`, so it works at any address it's served from.

In development, Vite forwards `/api` to the server. Set `MASTRA_API_URL` when the server isn't on `http://localhost:4111`:

```bash
MASTRA_API_URL=http://localhost:4000 pnpm dev:web
```

## Build and deploy

```bash
pnpm build
```

This builds the server into `.mastra/output` and the web app into `web/dist`. Start the server with `mastra start`.

Behind a reverse proxy:

- **Web app:** Serve the built `web/dist` as static files, not the Vite dev server, answering any path that isn't a file with `index.html`. Forward `/api/*` to the Mastra server on the same host name, without buffering, since the channel's live feed is a server-sent events stream. The sign-in cookie is then same-site, so nothing else is needed.
- **Studio:** Forward every path to the Mastra server and set `MASTRA_AUTO_DETECT_URL=true`, so Studio calls the server at the address the browser used.
- **Better Auth:** Behind an HTTPS proxy, set `BETTER_AUTH_URL` to the public address, for example `https://bot.acme.dev`. Better Auth reads it from the environment; without it, Better Auth takes its address from each request.
