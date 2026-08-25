# Realtime Chat

A small real-time, multi-room chat app for you and your friends.
Messages are stored on the server (in `data/messages.json`) so history survives page refreshes,
closing the browser, or switching devices — as long as the server itself stays running.

## Run it locally (to test)

```bash
npm install
npm start
```

Then open http://localhost:3000 in your browser. Open it in a second tab (or send the link
to a friend on the same network with a tunneling tool) to test with two people.

## Deploy it for free (Render.com)

1. **Create a GitHub repo and push this project**
   ```bash
   cd chat-app
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<repo-name>.git
   git push -u origin main
   ```

2. **Sign up at https://render.com** (free, GitHub login works).

3. **New + → Web Service**, connect your GitHub repo.

4. Fill in:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free

5. Click **Create Web Service**. Render will build and deploy it, giving you a URL like
   `https://your-app-name.onrender.com`.

6. Share that URL with your friend. Both of you open it, pick a name, and use the same
   room code to chat.

### A note on the free tier — and why history was disappearing
Render's free web services spin down after a period of inactivity and spin back up
on the next visit (can take ~30–50 seconds to wake up). Free services don't include a
persistent disk, so `data/messages.json` lives on a throwaway filesystem: every time the
service spins down and wakes back up, or redeploys, that file is gone and history starts
empty again. This is exactly what was causing history to vanish after a while, and why a
friend joining a room sometimes saw no previous messages — the server had already lost
them.

**The fix: store history in Upstash Redis instead of a local file.** Upstash's free tier
needs no credit card and takes about 2 minutes to set up:

1. Go to https://upstash.com and sign up (free).
2. Create a new **Redis** database (any region close to your Render region is fine).
3. On the database's page, find **REST API** and copy the `UPSTASH_REDIS_REST_URL` and
   `UPSTASH_REDIS_REST_TOKEN` values.
4. In your Render service, go to **Environment** and add both as environment variables
   with those exact names and the values you copied.
5. Redeploy (or it will pick them up on the next restart).

Once those two env vars are set, `server.js` automatically stores and reads all chat
history from Upstash instead of the local file — so it survives spin-downs, restarts,
and redeploys. If the env vars are absent, it quietly falls back to the old local-file
behavior (fine for testing on your own machine, but not for a real deployed link).

## Alternative free hosts
- **Railway.app** — similar flow to Render, generous free trial credits
- **Fly.io** — free tier, supports persistent volumes for true durability
- **Glitch.com** — good for quick testing, less reliable for always-on use

## Project structure
```
chat-app/
  server.js          # Express + Socket.io backend, handles rooms + persistence
  package.json
  public/
    index.html       # Frontend UI (single file, no build step)
  data/
    messages.json     # Auto-created; stores chat history per room
```
