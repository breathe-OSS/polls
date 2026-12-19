# BreatheOSS polls

Live audience polls for the BreatheOSS talk at DevFest Jammu 2026, served at polls.breatheoss.app.

- `/` is the voter page. It shows whichever poll is open and takes one vote per device.
- `/present` is the big screen. It shows the question, live bars, the QR code and the vote count.
- `/admin` opens, closes, reveals and resets polls.

The pages are static files in `public/`. A Cloudflare Worker (`src/index.ts`) serves them and runs one Durable Object that stores the votes in SQLite and pushes updates to every open page over WebSockets. The questions live in `src/polls.ts`.

## Presenter keys

Right arrow, Page Down or Space steps through the flow, so a clicker works. Each press opens the next poll, closes it, then reveals the answer (polls without an answer skip the reveal). W clears the screen back to the QR code, F toggles full screen and H hides the key hint.

The presenter and admin pages ask for the admin key once and remember it. You can also open them as `/present#key=<key>`, and the key is dropped from the address bar after loading.

## Run locally

```sh
npm install
echo "ADMIN_KEY=$(node -e 'console.log(crypto.randomUUID())')" > .dev.vars
npm run dev
```

`npm run check` type-checks the Worker. `ADMIN_KEY=<key> npm run load` connects 500 voters to the local server, votes twice from each and checks that exactly 500 votes count. It resets every poll before and after, so don't point it at the live site during the talk.

## Deploy

```sh
npx wrangler secret put ADMIN_KEY
npm run deploy
```

The custom domain route in `wrangler.jsonc` creates polls.breatheoss.app, which needs the breatheoss.app zone to be on the same Cloudflare account.
