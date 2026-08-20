# PrayerWalk Prototype

A lightweight mobile-first prayer-walking prototype.

## What works

- Real browser GPS using `navigator.geolocation.watchPosition()`
- Simulated demo route for desktop/testing
- Live OpenStreetMap map using Leaflet
- Route polyline, elapsed time and distance
- Pause/resume and finish flow
- Prayer/reflection capture
- Private saves in browser `localStorage`
- Privacy-safe mock community feed (shared posts never include the raw route)
- Basic installable PWA shell

## Prototype limitations

- Real GPS requires HTTPS (or localhost)
- Browser GPS is not reliable once a phone locks or aggressively backgrounds the tab; a production version should be native or wrapped with native background-location support
- No real accounts or cross-device database yet
- OpenStreetMap's public tiles are fine for modest prototype use but production traffic should use an appropriate hosted tile provider or Google Maps/Mapbox

## Run locally

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

For real GPS on a phone, deploy the folder to an HTTPS host such as Vercel, Netlify or GitHub Pages.
