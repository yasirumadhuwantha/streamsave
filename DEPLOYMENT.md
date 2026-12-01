# Public downloader deployment

This is a **single-instance anonymous service**, not an account system or an
unrestricted yt-dlp API. Node.js 22+, yt-dlp with EJS components, and FFmpeg are required.
FFmpeg is included in the image for local track merging. Node.js is explicitly
enabled for YouTube JavaScript extraction. No personal browser cookies are used.

## Run locally

Install Node.js 22+, yt-dlp, and FFmpeg, then run `npm ci` and `npm start` from the project
directory. Visit http://localhost:3000. If yt-dlp is not on PATH, set YTDLP_PATH
to its absolute executable path. Set FFMPEG_PATH to the FFmpeg executable if it
is not on PATH. Python installs should use `yt-dlp[default]` for EJS components;
official executables bundle these. `npm test` runs backend and frontend tests.
`npm run legacy` runs the old personal CLI; do not expose that CLI as a service.

## Deploy with Docker Compose

1. Use a Linux VPS with Docker Compose, a domain, and enough disk/bandwidth.
2. Copy `.env.example` to `.env`; set PUBLIC_ORIGIN to your actual HTTPS origin
   (for example `https://downloads.yourdomain.com`, without a path).
3. Run `docker compose up -d --build`.
4. Configure a host HTTPS reverse proxy to forward to `127.0.0.1:3000`.
   Expose only HTTPS/HTTP for certificate issuance, not port 3000.

Example Nginx location inside your **TLS-enabled** server block:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 1200s;
    client_max_body_size 4k;
}
```

Configure certificate renewal, per-IP connection/request/bandwidth limits, and
request timeouts at your reverse proxy or edge provider. The application does
not trust X-Forwarded-For: its hourly IP limit is **shared by everyone behind
the same reverse proxy**. Set DOWNLOADS_PER_IP_HOUR appropriately in Compose
and enforce real per-client limits at the trusted edge. Origin checks prevent
browser CSRF; they do not stop bots that forge HTTP headers.

Compose restricts CPU, memory, process count, capabilities, and filesystem
writes; it binds only loopback. Use a dedicated unprivileged host/VM without
sensitive services or credentials. Set a **filesystem/volume quota** as well:
application disk sampling is not an exact disk or bandwidth ceiling. Never
mount a browser profile, Docker socket, cloud credentials, or host directories
containing secrets into this container. Block private networks, cloud metadata,
and unwanted outbound ports at the host/provider firewall as defense in depth.
The internal proxy is a guardrail, not a sandbox for compromised dependencies.

## Defaults and behavior

- Two active downloads, ten waiting, one pending job per visitor session.
- Ten download attempts per socket IP per hour (including invalid attempts).
- 200 MiB final file limit; 512 MiB job reservation/monitored workspace limit;
  5 GiB managed storage budget. Reservations are conservative.
- Maximum reported duration: 15 minutes; running job timeout: 15 minutes.
  Missing duration/resolution metadata is accepted; time and byte limits still
  apply, but cannot guarantee a maximum playback duration or resolution.
- Files expire one hour after completion; cleanup checks every 30 seconds and
  on file listing/admission. In-progress file transfers delay deletion.
- Sessions last 24 hours. Clearing cookies loses access. Sessions and job
  indexes are in memory: restarting makes previous links inaccessible; old
  managed directories are later cleaned. Run **one instance per volume**.
- Only the `public-jobs` child of DOWNLOAD_DIR is managed. Old personal files
  are neither exposed nor deleted and do not count toward its storage budget.
- Closing the download page cancels queued/running work. Do not buffer SSE at
  your proxy. No resumable job history, accounts, CAPTCHA, or billing is built in.

See `.env.example` for settings. Docker Compose passes only the environment
keys listed in `compose.yaml`; add any desired limits there. For a direct
Node launch, `node --env-file=.env server.js` loads the example-style file.

## Supported content and privacy

This configuration selects **direct HTTP/HTTPS streams**, including separate
audio/video tracks merged locally into MKV by FFmpeg. HLS/DASH manifests, live
streams, playlists, DRM, and authenticated content remain unsupported. Direct
HTTPS tracks labelled mp4_dash/webm_dash are supported. FFmpeg inputs are restricted
to local file/pipe protocols; it cannot fetch remote media. Runtime downloading of
JavaScript components is disabled. Some sites only provide manifests, some omit
duration metadata, and some block datacenter IPs: those downloads fail.
Consequently this service supports **a subset of yt-dlp's supported sites**;
quality options cap the shorter dimension (height for landscape, width for portrait)
when metadata exists, not guarantees.
No browser cookie upload or account-login feature is provided.

HTTP(S) traffic is routed through an ephemeral loopback proxy. It validates
destinations, restricts ports, rejects private/reserved IPv4 and all IPv6,
resolves IPv4 on each new connection, and connects to the validated IP. Redirects
and new CDN connections must pass the same checks. IPv6-only hosts are unsupported.
yt-dlp extracts metadata on the server, so do not submit secret/private URLs.

Files require the originating browser's random HttpOnly SameSite cookie;
unguessable job IDs alone do not grant access. This is session isolation, not
encryption from the server operator. Your privacy notice should disclose URL
processing, temporary storage, cookie use, and any reverse-proxy access logs.
The app does not persist submitted URLs or print raw yt-dlp logs to visitors.

Before opening registration-free access, publish your own privacy notice,
acceptable-use rules, copyright/takedown contact, and any legally required age
restrictions. Download only content the user is authorized to save; follow
website terms and your hosting provider's policies. No access-control or DRM
bypass is implemented. A consent checkbox is not a substitute for compliance.

## Operations

- `docker compose logs --tail=100` and `/healthz` help monitor the app; the health
  endpoint checks HTTP responsiveness, not third-party site availability.
- Monitor disk, bandwidth, failed jobs, and costs externally; enforce spending
  caps with the hosting provider. Add edge abuse protection before wide promotion.
- Rebuild regularly (`docker compose build --pull --no-cache` followed by
  `docker compose up -d`) for yt-dlp, Node, OS and security updates. Review
  dependency advisories; the legacy CLI still has old development dependencies,
  excluded from the production image (`npm ci --omit=dev`). Do not run the
  legacy CLI with untrusted inputs.
- Docker named volumes outlive container recreation. Do not share one volume
  across instances. Scale-out requires a shared queue/session store and object
  storage, which are intentionally outside this single-server implementation.