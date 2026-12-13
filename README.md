# Beat Drop

A Windows program for making beat-synced Reels and TikToks with no watermark.

- Drop in a sound: it finds the beats. Drop in photos and clips: **Auto-sync** cuts them on the beat.
- Crop, text (with the CapCut-style outline + 3D shadow), filters and beat effects.
- Covers, a home screen of your edits, and templates that keep a sound and its timing with empty clip slots.
- Exports Instagram-ready MP4s with the bundled ffmpeg: H.264 High + AAC, 1080×1920, 30 fps, fast-start, and no metadata at all.

## Install

Go to **Releases** on this repo, download the newest `Beat Drop Setup x.y.z.exe` and run it. Windows may show "Windows protected your PC" because the installer isn't code-signed: click **More info → Run anyway**.

Your edits, photos and sounds are stored on your computer, in the app's own data folder.

## Shipping an update

1. Changes land on `main`. Each push builds a test installer you can grab from that run in **Actions**.
2. When you're happy, go to **Releases → Draft a new release**, create a new tag one higher than the last (e.g. `v0.1.1`), and click **Publish release**.
3. GitHub builds the installer with that version and attaches it to the release (about 3 minutes).
4. In the app, **Check for updates** on the home screen finds it, downloads it and installs it on restart.

Because this repo is private, the app needs a read-only GitHub key once: a fine-grained token with access to only this repo and **Contents: Read-only**. It's stored encrypted on the computer.

## Undoing a bad change

Revert the bad commit on GitHub, then publish a new release with a higher number. The app updates to it like any other update. Older installers stay on the Releases page too.

## Running from source

```
npm install
npm start
```

`npm run dist` builds the installer into `dist/`.

## Credits

Electron (MIT), ffmpeg via ffmpeg-static (GPL), mp4-muxer (MIT), fonts from Google Fonts / Fontsource (OFL) plus Borsok and Unique (their own free licences).
