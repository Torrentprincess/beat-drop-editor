# Beat Drop

A Windows program for making beat-synced Reels and TikToks with no watermark.

- Drop in a sound: it finds the beats. Drop in photos and clips: **Auto-sync** cuts them on the beat.
- Crop, text (with the CapCut-style outline + 3D shadow), filters and beat effects.
- Covers, a home screen of your edits, and templates that keep a sound and its timing with empty clip slots.
- Exports Instagram-ready MP4s with the bundled ffmpeg: H.264 High + AAC, 1080×1920, 30 fps, fast-start, and no metadata at all.

## Install

Go to **Releases** on this repo, download the newest `Beat Drop Setup x.y.z.exe` and run it. Windows may show "Windows protected your PC" because the installer isn't code-signed: click **More info → Run anyway**.

Your edits, photos and sounds are stored on your computer, in the app's own data folder.

## Updates

Every push to `main` builds a new installer and publishes it as a release automatically (`v0.1.<build number>`), like a website redeploying on push. Nothing installs by itself: in the app, **Check for updates** on the home screen shows **Update to x.y.z**, and it only downloads and installs when you click it.

## Undoing a bad change

Revert the bad commit (or ask Claude to). The revert is a new push, so it ships as a new, higher version and the app offers it like any other update. Older installers stay on the Releases page.

## Tests

`npm test` drives the real app end to end: sound, photos, text, a Lottie sticker, a transition, cover and end card, an export (checked with ffmpeg: H.264 1080x1920, AAC, 30 fps, fast-start, no encoder tags) and a restart to make sure the edit reopens intact. GitHub runs it before every release, so a broken build never ships. If it fails, GitHub files a **report** issue automatically. In the app, **🩺 Self-check** on the home screen tests every core feature on your PC and makes a report you can send in one click. See [TESTING.md](TESTING.md).

## Running from source

```
npm install
npm start
```

`npm run dist` builds the installer into `dist/`.

## Credits

Electron (MIT), ffmpeg via ffmpeg-static (GPL), mp4-muxer (MIT), gl-transitions (MIT; two transitions BSD), d3-ease (BSD-3), lottie-web (MIT), fonts from Google Fonts / Fontsource (OFL: Titan One, Lilita One, Luckiest Guy, Bangers, Bebas Neue, Montserrat, Poppins, Archivo Black, Baloo 2, Righteous, Permanent Marker, Inter and more), DejaVu Sans (Bitstream Vera licence; see app/fonts/DejaVu-LICENSE.txt) plus Borsok and Unique (their own free licences).
