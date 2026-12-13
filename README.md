# Beat Drop

A Windows program for making beat-synced Reels and TikToks with no watermark.

- Drop in a sound: it finds the beats. Drop in photos and clips: **Auto-sync** cuts them on the beat.
- Crop, text (with the CapCut-style outline + 3D shadow), filters and beat effects.
- Covers, a home screen of your edits, and templates that keep a sound and its timing with empty clip slots.
- Exports Instagram-ready MP4s with the bundled ffmpeg: H.264 High + AAC, 1080×1920, 30 fps, fast-start, and no metadata at all.

## Install

Go to **Releases** on this repo, download `Beat Drop Setup x.y.z.exe` and run it. Windows may show "Windows protected your PC" because the installer isn't code-signed: click **More info → Run anyway**.

Your edits, photos and sounds are stored on your computer, in the app's own data folder.

## Undoing a bad change

Every change is a commit. To go back to an earlier version, download the installer from an older release, or revert the commit on GitHub and push a new tag (`v0.1.1`, `v0.1.2` …). Each `v*` tag builds a new installer automatically (see **Actions**).

## Running from source

```
npm install
npm start
```

`npm run dist` builds the installer into `dist/`.

## Credits

Electron (MIT), ffmpeg via ffmpeg-static (GPL), mp4-muxer (MIT), fonts from Google Fonts / Fontsource (OFL) plus Borsok and Unique (their own free licences).
