# Release operations

## Current hosting

Render web service: `peerdrop-pb1803`, Singapore, single Node process, GitHub auto-deploy from `main`.
Public URL: https://peerdrop-pb1803.onrender.com
GitHub Actions workflow: `.github/workflows/ci.yml`.

The public URL can sleep on free hosting. Live configuration and health must be rechecked on each release.

## Deployment gates

1. Ensure CI tests, build and protocol loopback benchmark all pass.
2. Verify `GET /health` returns `status: ok`; `GET /ready` reports protocol version and whether TURN credentials are configured.
3. Open site and verify room creation, QR join, small transfer and mobile download.
4. Verify blocked third websocket, expired room and malformed signals.
5. Test large-file streamed saving on compatible browser, plus mobile fallbacks.
6. Verify cross-network operation; relay success requires an independently provisioned TURN server.
7. Record benchmark environment and results rather than invented speedups.
8. Only then mark a release candidate stable.

## TURN checklist

- Provision Coturn compatible relay; set `TURN_URLS` and `TURN_SHARED_SECRET` as server secrets.
- Set `PUBLIC_ORIGIN` to the production HTTPS origin.
- Confirm short-lived ICE configuration and TLS/UDP port reachability.
- Compare direct and TURN-relayed network diagnostics with two real devices.
- Watch TURN billing/bandwidth, rate limits and abuse reports.

## Rollback

Use Render dashboard to redeploy a known working commit (previous baseline: `4ed893a`, or v1 `142b3e9`). Do not force-push main simply to roll back. Verify `/ready` and a new transfer afterwards.

## Production observability

`/health` exposes aggregate counts, active rooms, active connections and process uptime; no room codes or payloads. `/ready` exposes availability and TURN configured flag, not secrets. Use Render logs and GitHub Actions for incident investigation. Metrics currently reset on instance restart and are not stored in a time-series backend.
