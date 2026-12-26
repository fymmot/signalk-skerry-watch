# Working on Skerry Watch

For coding agents, and people new to the code. What to run and what to look out for; the docs linked here say how things
work and why.

## What is where

| Path | What |
| --- | --- |
| `src/` | The Signal K plugin (TypeScript). `src/format/` makes the text the watch shows, `src/ble/` is Bluetooth. |
| `web/` | The web app for choosing pages. It uses the plugin's own code from `src/`. |
| `watch-app/` | The Garmin watch app (Monkey C). It only draws the text it receives. Not in the npm package. |
| `fixtures/` | Test data shared with the phone app, which can also send to the watch. |
| `docs/watch-protocol.md` | What the plugin, the watch app and the phone app send each other, and the settings document. |
| `docs/development.md` | Building, releasing, design decisions and testing on board. |
| `watch-app/README.md` | The watch app's files, how it behaves and how to add a watch. |

## Checks

| After a change to | Run |
| --- | --- |
| `src/`, `web/`, `test/`, `fixtures/` | `npm run typecheck` and `npm test` |
| `web/` | also `npm run web:dev`, and look at it on http://127.0.0.1:3333/ |
| `watch-app/` | `npm test` and `python3 tools/watch-tests.py --key <developer key>` |
| how the watch app looks | also look at it in the simulator, on a small and a large screen. `python3 tools/demo/record.py --key <developer key> --play` shows every page with made-up values, but closes an open simulator first. For another watch, change `WATCH` in the script, and don't commit that |

Some of the Bluetooth tests need Linux, so `npm test` skips them on a Mac. The CI on GitHub runs `npm test` but not the
watch app's tests, so run those yourself.

## The watch simulator

- Use `tools/watch-tests.py` for the unit tests. Add a file or a test's name to run only that. `monkeydo … -t` with all of
  them stops partway without a result, which says nothing about your change.
- There is only one simulator on a computer, and other sessions may be using it. Don't close one you didn't start.
- Stopping `monkeydo` leaves its `java` and `shell` processes running, and the simulator then answers nobody else. Stop
  those too, but only your own.
- Give builds that run at the same time an output folder each, or the compiler mixes them up.
- The simulator has no Bluetooth of its own, so the link to the boat can only be tested on a real watch.

## Keep versions compatible

People update the plugin, the watch app and the phone app at different times. Read
[Compatibility](docs/watch-protocol.md#compatibility) before changing a message or the settings document. In short:

- Only add to messages, last. Raise the protocol version only when an older watch would show something wrong.
- Raising `schemaVersion` takes a step in `src/settings/convert.ts`.
- Never change `fixtures/release-0.1.0.json`, or the same strings in `watch-app/test/CompatibilityTest.mc`.
- The phone app has copies of the files in `fixtures/` and its own version of `src/format/`. Say so when a change needs to
  be made there too.

## Design of the watch app

The user is steering a boat and gives the watch one quick look. How each page behaves is in
[watch-app/README.md](watch-app/README.md#how-it-behaves). These choices are made; ask before changing one, and draw a
new look for a small and a large watch before building it.

**Pages**

- One large value, with up to two small ones under it. Leave out what the skipper doesn't need at that moment, and put
  the rest one tap away. The wind dial shows only the apparent wind speed until the user turns on more.
- The course page shows the next turn: no warning for being off the route, no laylines. The route map shows only the
  planned route, and no line from the boat, as the watch doesn't know where land is.
- The anchor page only shows the anchor. The alarm is the anchor plugin's, and the watch just buzzes with it.
- The waiting screen is text with three dots above it that light up one at a time. It has no picture.
- The icon is two low skerries over the horizon, with two lines in the water. Use it once in a picture, and small. Never blow it
  up or use its parts as decoration.
- The gold sky and the blue swell are only for the store pictures, not for the app.

**Type**

- Roboto Condensed: bold white numbers, regular grey units and labels. Use the sizes in `Fonts.mc`, not new ones.
- The number is centred, and the unit hangs after it. Both move left only when the unit needs the room.
- A value that is too wide gets the next smaller size. Never cut it off. A missing value is a grey bar.

**Colour**

- Take colours from the palette in `PageView.mc` and `Screen.mc`. Those in `source-mip/` must be among the 64 that such a
  screen has.
- Red is port and green is starboard. Orange marks the apparent wind and light blue the true wind. Orange and red also
  mark warnings and alarms.
- Never let colour alone say something: night mode takes it away, and the dimmed screen makes it weak. Zones also have a frame or a filled
  plate, and AIS targets differ in size and shape.
- The turn arrow is white until the turn is close, so that its colour means "soon".
- Night mode is all red, with a muted green to starboard. Every new thing drawn needs its night colour in `setPalette`.
- A dimmed screen may light at most 10% of its pixels. That is about how many, not how bright, so it has the page's own
  colours but fewer things, and thin digits on a page of several values. It moves a little each minute. A new page needs a dimmed
  version: measure its lit pixels with wide values such as `28.8`, and with alarms.
- The dimmed wind dial has the apparent wind speed and one orange arrow. Its other numbers are white, so that only the arrow has a
  colour.

**All 56 watches**

- All are round, from 218 to 466 px wide. Positions in `PageView.mc` are for 218 px: scale them with `_s`, `px()`, `y()` and
  `pen()`, and never write a size in real pixels.
- The screen is narrower higher up and lower down. Measure the text and use `chord()` for the room there is. The compass
  ring takes more of it.
- What differs between watches goes in the `source-*` folders, not in checks for a model. Check with `has` before calling
  something that not all watches have.
- The watches without vector fonts have only the characters in `tools/graph-font.py`, and only digits in the value fonts.
- Everything must work without a touch screen, as on the Forerunner 255.
- Look at a changed page on each of these, by day and at night, dimmed on the AMOLED ones, and with long values
  such as `1013.2 hPa` and `-112.4 A`:

| Watch | Why |
| --- | --- |
| `vivoactive4s` | Smallest screen, 64 colours, bitmap fonts |
| `fr255` | No touch screen |
| `fenix7x` | 64 colours with vector fonts |
| `venu3` | AMOLED with bitmap fonts |
| `vivoactive6` | AMOLED with vector fonts, and the one in the demo |
| `fenix9pro51mm` | Largest screen |

- The web app draws its previews with its own copy of the layout, `web/face.ts`. Change it too, and then make the demo and the
  pictures again ([how](docs/development.md)).

## Never change

- The plugin id, `signalk-garmin-watch`: saved settings and the phone app depend on it. The npm package has another name.
- The watch app's id in `watch-app/manifest.xml`: updates depend on it.

## Other rules

- The version is in `package.json`, `CHANGELOG.md` and `watch-app/source/Protocol.mc`, and a test checks that they agree.
- Build new settings for the watch pages in `web/`. The phone app opens the same editor.
- Never commit a signing key, or addresses and names from someone's boat.
- `dist/` and `public/app.js` are built files. Don't edit them.

## Texts

- `README.md` is for someone who has never seen the project. Give a new feature about one sentence, and put technical
  details in `docs/`. The Signal K App Store shows it too, so use plain Markdown without HTML, and full
  addresses in links to other files.
- Add what users will notice to `CHANGELOG.md`.
- The project, the plugin and the store listing are called Skerry Watch. On the watch itself the app is called just Skerry, so
  write "Open Skerry on the watch". Call the app on the phone "the phone app".
