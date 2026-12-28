# 004 · Cups

*Every cup gets a stamp.*

**[Try it in your browser →](https://ellejansick.com/playground/cups/play/)** · Code Sketch 004 by [Elle Jansick](https://ellejansick.com)

Cups is a coffee log that feels like a café loyalty card. Each cup you drink becomes a little cut-out sticker on today's stamp card. Fill a card and it gets a FULL CARD stamp; the month turns into a punch card; your friends' cups show up next to yours; and a widget keeps today on your home screen.

![Cups: a full card, your own cut-out cup, the punch card, friends, the month](screenshots/cups-hero.png)

**Watch the walkthrough:** [reels/Cups walkthrough.mp4](reels/Cups%20walkthrough.mp4) (vertical, with voiceover).

It installs to a phone's home screen, works offline, and keeps your log on your device. Plain HTML, CSS and JavaScript: no framework, no build step.

> **Friends is built but switched off.** The sign-in, sync, schema and widget code are all here, but no backend is connected, so the hosted app shows "Opening soon" with a sample preview. The sync path has not been run against a live project.

## Why it exists

Caffeine trackers are forms and charts. A café loyalty card is a better interface for the same facts: it's one glance, it's tactile, and a full one feels like something. So the whole app is that object. A day is a card, a month is a punch card, and logging a coffee is a rubber stamp.

## What it does

- **Stamp a cup.** Pick one of 14 cut-out cups (espresso to café de olla), or use **your own photo**: keep it round, or tap **Remove background** to cut your actual mug out into a sticker. That runs on the phone, so photos are never uploaded. Then add the strength, the time, where you were and a one-line note.
- **Today is a stamp card.** Cups land in the slots with a rubber-stamp thunk, slightly crooked like real stickers. Ten makes a **FULL CARD** ("free refill, from yourself"), and a fresh card starts below.
- **Caffeine.** Every cup carries an estimate, and Today shows a meter against the usual 400 mg daily guide. The subtitle notices how the day is going, from "first stamp of the morning" to "are your hands okay?"
- **The punch card.** A month of days, each showing its cups. Any week with coffee every day gets a **FULL WEEK** stamp. A week that straddles two months is stamped on the month holding most of it.
- **Friends (switched off, see above).** Sign in with an emailed 6-digit code, add friends with a short invite code, and see everyone's cups and caffeine for today, ranked, with streaks. Friends see cups, times and caffeine only, never photos, places or notes.
- **The month.** "54 cups in November." as a crowd of cups, with your usual order, favorite spot, biggest day, earliest cup, caffeine per day and longest streak. You can save it as a poster.
- **Widget.** Small and medium iPhone widgets: today's cups and caffeine, plus your friends on the medium one. It reads from the friends backend, so for now it only has sample data (key `demo`).

![The widgets](screenshots/widgets.png)

## How the tricky parts work

### Cutting your mug out, on the device
Background removal is [`@imgly/background-removal`](https://github.com/imgly/background-removal-js) 1.6.0 running an ISNet segmentation model in WebAssembly. Three things make it usable on a phone:

- **It runs in a worker.** On the main thread, inference froze the page for about 4.5 seconds on a fast laptop. `cutter()` builds a small module worker from `cutRun`, so the sheet stays responsive, Cancel is a real `terminate()`, and each attempt starts clean. That last part matters: the library memoizes its setup, so on the main thread one failed download would keep failing until a reload. If a worker can't start, it falls back to the page.
- **It uses the small model.** The library's default is an 88 MB model. At sticker size the 44 MB quantized one looks nearly the same, so that's what ships: about 56 MB with the engine. The button says so before you tap, and progress is shown in percent.
- **It's downloaded once.** The service worker keeps the engine and model in their own cache (`cupscutter-1.6.0`), separate from the app's, so a new version of Cups doesn't fetch them again and cutting works offline after the first time.

(`browser/app.js`: `CUTTER`, `cutter`, `cutIt`; `browser/sw.js`: `CUTTER_FROM`)

### From a mask to a sticker
A raw cut-out has faint haze and stray specks, and one speck in a corner wrecks the crop. `trimCut` zeroes every pixel under alpha 48, then `dropSpecks` flood-fills the image into connected pieces and drops any smaller than 4% of the largest. What's left is cropped to its bounding box, scaled to at most 520 px, and stored as a PNG. The white sticker edge is not baked in: it's four stacked CSS `drop-shadow` filters, the same ones the built-in cups use. The round crop is saved alongside, so a cut-out can go back to being a photo.

### A day is a local day
"Today" is the hard part of a streak. Cups are stored as UTC milliseconds and grouped by a local calendar key (`dkey`). Date math steps with `setDate` or rounds to whole days, because a day is 23 or 25 hours long when the clocks change. `streakNow` counts back from today, or from yesterday if today's card is still blank, so a streak doesn't vanish at breakfast. At 12:30 am, "1 hr ago" or a typed 11:30 pm files the cup under last night (`whenAt`), and a card left open overnight turns over by itself (`newDay`).

### Caffeine
Each kind has a typical dose in mg (`MG`), from 63 for an espresso to 200 for a cold brew; your own photo counts as 100. Strength multiplies it: decaf 0, light 0.5, regular 1, double 2. The result is saved with the cup, so changing the table later doesn't rewrite your history. These are rough numbers, for a feel. The meter compares the day with the usual 400 mg guide for healthy adults.

### The poster is redrawn, not screenshotted
`savePoster` draws the month onto a 1080 x 1920 canvas from the data. It starts at 7, 9 or 12 columns and adds more until every cup fits above the caption, so a 200-cup month loses none. The canvas has no `font-stretch`, so the condensed title is drawn through a horizontal `scale()`. Phones get the share sheet; everything else gets a download.

## Architecture

### File map

```
browser/                 the complete web app, about 2.4 MB
  index.html             all CSS and design tokens, the #app root, service worker registration
  app.js                 storage, dates, screens, stamp sheet, cutter, poster, friends (one IIFE)
  config.js              Supabase URL and anon key; both empty, which switches friends off
  sw.js                  precache list, cache-first fetch, the cutter's own cache
  assets/web/cups/       14 cup cut-outs (PNG); cups.js holds their sizes
  assets/sfx/            the stamp sound
  fonts/                 Archivo and Instrument Serif Italic (WOFF2)
ios/
  project.yml            xcodegen project: the Cups app + the CupsWidget extension
  sync-web.sh            copies browser/ into Cups/web and writes Shared/Config.swift
  Cups/App/              SwiftUI shell: a WKWebView over a cups:// scheme handler
  CupsWidget/, Shared/   the widget, its views and its one network call
supabase/schema.sql      tables, row-level security, functions
screenshots/, reels/     images and the walkthrough video
INSTALL.md               run each part, switch on friends
```

### Data flow

```mermaid
flowchart LR
    S[Stamp sheet] --> DB[(IndexedDB cups)]
    DB --> UI[Today, punch card, month, poster]
    P[Your photo] --> W[Worker: background removal] --> T[trimCut] --> S
    DB -. "signed in: id, kind, time, mg" .-> SB[(Supabase)]
    SB -. friends' cups .-> F[Friends tab]
    SB -. "widget_summary(key)" .-> WG[iPhone widget]
```

Dotted lines are the switched-off half.

### Screens

A hash router (`render()`) maps `#/today`, `#/cal/2026-11`, `#/day/2026-11-30`, `#/month/2026-11` and `#/friends` to a function in `screens` that returns `{ bg, html, mount }`. A mistyped date falls back to the current one. The stamp sheet pushes a history entry, so a phone's back button closes the sheet instead of leaving.

### Storage

IndexedDB `cups`, version 1, one store keyed by `id`:

```js
{ id: 'c…', kind: 'latte', at: 1796000000000, strength: 'regular', mg: 126, where: 'Home', note: '',
  photo: Blob, cut: true, round: Blob }   // the last three only on your own photo
```

Settings (last kind, mute, sync outbox) are one JSON object in `localStorage` under `cups.pref`. Sample cups have ids starting with `d`, so "Start fresh" removes only those, and they are never uploaded. `?demo=1` uses a separate database, `cups-demo`. If the browser refuses a database, cups are kept in memory and Today says they won't last.

### Friends sync

Local first: a cup is written to IndexedDB, the screen updates, and only then does `pushCup` copy it up. A failed write lands in an outbox (`PREF.outbox`); `syncAll` runs on launch and when you open Friends, upserts everything local, replays the queued deletes, and clears the outbox. It is one-way. The phone is the source of truth, and signing in on a second phone does not bring your cups down.

**Row-level security** (`supabase/schema.sql`) is on for all three tables. You can read and write your own cups, and read those of people you share a `friendships` row with. Adding a friend goes through `add_friend(code)`, a `security definer` function that writes both directions. The widget has no login: `widget_summary(key, since)` takes a secret per-person UUID and returns names, kinds and totals.

**This needs hardening before it goes live.** As written, friends can read each other's whole profile row, which includes the widget key; `add_friend` returns that row too; anyone with a 6-character code becomes a friend without approval; and friends can read your full history, not just today.

### The widget

WidgetKit with an App Intent configuration that holds the widget key. It uses a key and a network call instead of an App Group so it runs on a free Apple developer account. The timeline refreshes every half hour and just after midnight. The app also asks for a reload a couple of seconds after each stamp.

## Run it

```sh
git clone https://github.com/bratsummerneverdies/cups.git
cd cups/browser
python3 -m http.server 8000
```

Open **http://localhost:8000**. Add `?demo=1` for six weeks of sample coffee. For your phone, the iPhone app or friends, see [INSTALL.md](INSTALL.md).

**To ship a change:** list any new file in `FILES` in `sw.js` and change the `CACHE` string (keep the `cups-` prefix). Installed copies update on the next visit.

## Browser support

Built for current Chrome and Safari. Checked in headless Chrome at seven sizes from 320 x 568 to 1440 x 900. The current version has not been re-tested in Safari or on a phone. Opening a HEIC photo depends on the browser: Chrome can't, and the app says so. There are no automated tests in this repo.

## Privacy

No account, no analytics, no server. Photos never leave the device. The only outside requests are the background remover's code and model, from `cdn.jsdelivr.net` and `staticimgly.com`, and only after you tap **Remove background**. If friends were switched on, each cup's id, kind, time and caffeine would be uploaded, never photos, places or notes.

## Known limits

- **One device, no backup.** There is no export or import of the log. Clearing site data deletes it, and Safari can clear sites you haven't opened in a while unless they're on your home screen.
- **Time zones.** Days follow the phone's current time zone, so a cup logged abroad can move to a neighboring day when you fly home.
- **Dates.** You can change a cup's time, but not move it to another day.
- **iPhone app.** `ios/Cups/web` is a copy. Run `ios/sync-web.sh` after any change in `browser/`.

## How it was made

- **Design:** the same brand kit as Twenty (Archivo, Instrument Serif, cut-out stickers with a white edge), pushed to tomato and cream with a loyalty-card metaphor so it feels like its own app. Three directions were explored first (Order Ticket, Stamp Card, Cupboard); Stamp Card won.
- **Cups:** 14 photos generated with Seedream and cut out with BiRefNet (about $0.45), each with a real-world height so an espresso stands shorter than a to-go cup.
- **Sound:** the stamp thunk is from the Twenty ElevenLabs set.

## Credits and licenses

| What | From | License |
| --- | --- | --- |
| `@imgly/background-removal` 1.6.0 | [IMG.LY](https://github.com/imgly/background-removal-js), loaded from a CDN | **AGPL-3.0**, or a commercial license from IMG.LY |
| ISNet model | [DIS](https://github.com/xuebinqin/DIS), served by IMG.LY | MIT, per the library's third-party list |
| ONNX Runtime Web | Microsoft, loaded from a CDN | MIT |
| `supabase-js` 2.45.4 | Loaded only if friends is switched on | MIT |
| Archivo, Instrument Serif | Google Fonts, bundled | SIL Open Font License |

Cups' own code is licensed under the [GNU AGPL v3.0](LICENSE), to match the background remover it uses. You can use, change and share it, as long as anything you publish or host from it is also open source under the same license. A closed product would need IMG.LY's commercial license and separate permission for the Cups code. The app also works with the background remover taken out (`CUTTER` and `cutter` in `app.js`).

Built November 2026. Play it at [ellejansick.com/playground/cups/play](https://ellejansick.com/playground/cups/play/), or see [INSTALL.md](INSTALL.md) to run your own copy.
