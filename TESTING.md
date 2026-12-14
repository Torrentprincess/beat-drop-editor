# Testing protocol

Beat Drop is checked at three points. Anything that fails turns into a report Claude can read.

## 1. Before every release (automatic)
Every push to `main` runs `tests/smoke.test.js` on a Windows machine on GitHub before anything is published.
It drives the real app like a person would: sound, photos, text, stickers, group zoom, transitions, cover/end card,
export (checked with ffmpeg), restart and reopen, Mix box, re-cut selected, group move/resize/crop, Ctrl+G groups,
Mix into a group, lock, iPhone HDR .mov import, and finally the in-app self-check.

- **Pass:** the release is published and the app offers the update.
- **Fail:** nothing is published (the last good version stays live), and an issue labelled **report** is filed
  with the step that broke and the test log. The failure screenshot is under the run's Artifacts.

Run it locally: `npm test` (Linux: `xvfb-run -a npm test`).

## 2. On your own PC (one click)
Home screen → **🩺 Self-check**. It runs every core feature on a throwaway test edit in a hidden window with
its own temporary storage, so real edits are never touched (about 15–60 s). It checks storage, fonts, beat detection,
photos, auto-sync, preview, text, transitions/WebGL, lock, groups, re-cut selected, Mix box, save and reopen,
phone .mov conversion, Instagram export, hidden errors, and whether GitHub is reachable for updates.

The report includes app/Windows/GPU info, every check's result, the last 25 errors from the error log and the
end of the updater log. Buttons: **Send report to Claude** (opens a pre-filled GitHub issue labelled `report`;
also copies it), **Copy report**, **Save report…**. There's a box to describe anything weird even when every check passes.

## 3. The error log (always on)
Editor errors, crashes and failed checks are appended to `errors.log` in the app's data folder
(`%APPDATA%\Beat Drop`). The self-check report carries its newest lines.

## For Claude
`gh issue list -R Torrentprincess/beat-drop-editor --label report` lists every report. When a feature is added,
add a check for it to `tests/smoke.test.js` (UI level) and, if it's a core function, to `selfTest()` in `app/index.html`.
Prove each new check fails when the feature is broken on purpose, then restore it.
