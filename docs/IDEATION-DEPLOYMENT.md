# Hosting the ideation canvas

Use the same Node service for the web app, the board API, text collaboration, and canvas synchronization. Build with Node 24 using `npm ci && npm run build`, then start with `npm start`. The server serves the generated web assets. The host must pass WebSocket upgrades and server-sent events through to that service.

The Render blueprint tracks `jarwiz-lean-preview` and the service at `https://jarwiz-lean-preview.onrender.com/`. The free preview is configured for demo replies and its board directory is `/tmp/jarwiz-boards`. A fresh Render instance or a new deploy can lose that directory. Store real team boards on a persistent volume and set `JARWIZ_BOARD_DIR` to a directory on it. For example, attach a volume at `/var/data` and set `JARWIZ_BOARD_DIR=/var/data/jarwiz-boards`. Run one server process per board directory. Moving a service to a persistent disk requires the appropriate Render plan and any previous data should be copied from a backup.

Set `JARWIZ_ORIGIN` to the exact HTTPS URL. On Render this defaults to `RENDER_EXTERNAL_URL`. Supply `VITE_TLDRAW_LICENSE_KEY` for that domain when building. **OpenAI API key** in board chat connects an individual user's API project. Keep `JARWIZ_CHAT_DEMO=1` for the free demo and use the **Live replies** label to verify that a key session is active. Research and image generation need access to the relevant provider tools and models.

From the service machine, use the SQLite backup command to capture the canvas, documents, variants, comments, decisions, tasks, and stored assets together. The `save` command works against a running service. Restore into a stopped service with a fresh data directory or a free board ID. The file retains membership hashes, so invitees and owners use their existing browser sessions after restoration.

```sh
node scripts/board-backup.mjs save "$BOARD_ID" "$JARWIZ_BOARD_DIR" /path/to/board-backup.sqlite
node scripts/board-backup.mjs restore "$BOARD_ID" /path/to/restore-directory /path/to/board-backup.sqlite
```

Keep a backup outside the service disk. API keys are held separately in memory. Interrupted requests with user API credentials can resume after the requesting person reconnects. Retried tasks reuse their original request and result identity at publication.

Check `/api/health` and `/api/capabilities` on the hosted URL. The ideation build reports `ideation: true`. Create a reference and a prototype, then invite a second browser to coedit and choose a variant. Verify research separately with a configured API key and inspect its source URLs. Record the deployed Git commit alongside the results.
