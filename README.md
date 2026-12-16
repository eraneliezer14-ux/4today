# 4today

A colorful Hebrew to-do app for Windows computers and phones.

Write what you need to do today and tap the circle next to a task when it's done. The circle turns green with a ✓ and plays a little sound, and the progress bar at the top shows how much is already done. Finish everything and the screen fills with confetti.

- Split tasks into subtasks, reorder by dragging, edit and delete (with undo)
- Give any task a time, and get an alert ("יש לך עכשיו …!") when it arrives
- Write notes for any task, with headings, bold, text sizes, colors and checklists
- Light and dark mode
- Everything is saved on your device. No internet, no account, no install.

## Download

**Windows:** [Download 4today.exe](https://github.com/eraneliezer14-ux/4today/releases/latest/download/4today.exe) (Windows 10 / 11, portable)

**Phone (iPhone and Android):** open [candol-links.web.app/4today](https://candol-links.web.app/4today/) and add it to your home screen (iPhone: Share → Add to Home Screen).

## Run from source

```
npm install
npm start
```

- `node scripts/build.js` builds the Windows exe into `dist/`
- `node scripts/build-web.js` builds the phone version into `web-dist/`
- `npm test` runs the Windows tests, `node tests/web-tests.js` runs the phone tests (iPhone and Android engines)
