# Skerry Watch, the watch app

A Connect IQ app for round Garmin watches ([the list](../README.md#watches)). It shows boat values from a
Signal K server, sent straight from the boat by the `signalk-skerry-watch` plugin over Bluetooth LE. It can also
take the same messages through the phone, over Connect IQ's phone link.

The watch app **only draws the text it receives**: no unit conversion, rounding or Signal K parsing. A recording saves the
numbers as they come. The
messages are described in [docs/watch-protocol.md](../docs/watch-protocol.md).

**Status:** protocol version 3. Used on a real vívoactive 4S (firmware 8.30) over Bluetooth. It runs on a real
vívoactive 6 too. The other watches are only tried in the simulator, which has no Bluetooth of its own.

## Install on a watch

The app isn't in the Connect IQ Store yet. Each [release](https://github.com/fymmot/signalk-skerry-watch/releases)
has a file for each watch, such as `skerry-watch-vivoactive4s.prg`. It works with other versions of the plugin too, but some
new features need both.

1. Connect the watch to a computer with its USB cable. On a Mac you need a program that can open MTP devices.
2. Copy the file for your watch to its `GARMIN/APPS` folder.
3. Disconnect the watch. **Skerry** is now in its list of apps.

## App id

| | |
| --- | --- |
| UUID | `afbbbc07-1424-48ea-9333-9ae6601335e6` |
| In `manifest.xml` | `afbbbc07142448ea93339ae6601335e6` |

Updates and the phone link find the watch app by this id. Never change it.

## Files

| Path | What |
| --- | --- |
| `source/Protocol.mc` | Splits Config, Values, Route and Trail messages (protocol version 3). No formatting. |
| `source/Model.mc` | The Config, latest Values, Route and Trail, status, age, current page and whether the route map is up. |
| `source/WatchLink.mc` | Hello, heartbeat and bye over Connect IQ phone app messages. Paused while Bluetooth carries the data. |
| `source/BleLink.mc` | The direct link to the boat over Bluetooth LE: scanning, the "Boat" setting, hello, heartbeat, history requests and bye. |
| `source/Framing.mc` | Splits messages into 20-byte pieces and joins them back (the plugin's framing). |
| `source/SkerryWatchApp.mc` | The app. Kept small, as watches with glances load it for the glance too. |
| `source/Session.mc` | The full app at work: model, links, timers and the watch compass; saves the glance's snapshot on close. |
| `source-amoled/`, `source-mip/` | By screen: the colours, and whether it dims. |
| `source-vector/`, `source-bitmap/` | By fonts: the watch's own Roboto Condensed at any size, or the app's from `fonts/`. |
| `source-glance/`, `source-noglance/` | The glance, or none. |
| `source/PageView.mc` | Draws the pages (one value, two values, one large and two small, wind dial, course and its route map, anchor) and the states. |
| `source/DemoTrip.mc` | The demo: five minutes of made-up sailing, worked out from the time, in a model of its own. |
| `source/SailRecorder.mc` | Records a sail as a Garmin activity, with the boat values the plugin sends for it. |
| `source/Night.mc` | Whether it is dark, for night mode's Auto: where the watch is, and how high the sun is. |
| `source/PageDelegate.mc` | Swipe up or down between pages; a tap on the course page shows its route map, and a tap on a value its history. The menus, also those for recording. |
| `test/ProtocolTest.mc` | Unit tests, using the example messages from the brief (the course page's too). |
| `test/CompatibilityTest.mc` | Reads what the first release sends, and what a newer sender may add. |
| `test/ModelTest.mc` | The heading, AIS and target angle entries, the route and the route map's toggle. |
| `test/HistoryTest.mc` | The history request and answer, and opening, changing and closing the graph. |
| `test/DemoTest.mc` | The demo's values stay reasonable, and nothing in it is saved. |
| `test/RecordingTest.mc` | The values for a recording, when the watch asks for them, and the summary with its track. |
| `test/NightTest.mc` | The sun's height against known values, the three choices, and the setting from before Auto. |
| `test/FramingTest.mc` | Framing and boat choice, with the plugin's own bytes. |
| `resources/properties/`, `resources/settings/` | The "Boat", "Compass ring" and "Night mode" settings, changed in the Garmin Connect app. |
| `resources/fitcontributions.xml` | What Garmin Connect calls the boat values in a recording, and their units. |
| `resources/` | Strings. |
| `devices/` | For each watch, the model it sends in the hello. |
| `fonts/` | The app's own fonts for each screen width, made from Roboto Condensed (Apache License 2.0) by `../tools/graph-font.py`. |
| `icons/` | The launcher icon in each size, made with `rsvg-convert` from the SVGs there: `launcher.svg`, and for the watches with 64 colours `launcher-64-colours-small.svg` at 30 px and `launcher-64-colours.svg` at 40 px. After a change, make the PNGs again. The same picture as a tile is `../assets/icon.svg`. The web app has a simpler one for its tab, `../public/favicon.svg`, and its picture of the glance has a copy of `launcher.svg`, `../public/icon-watch.svg`. Signal K's list of apps has its own, `../assets/icon-signalk-2.png` from `icon-signalk-2.svg`, with the same picture on a watch. Give it a new name when it changes after a release: browsers keep the old one. |

## Watches

`monkey.jungle` says which of the folders above each watch uses. To add one:

1. Its id in `manifest.xml`, and its two lines in `monkey.jungle`. `compiler.json` in the SDK's folder for the watch has
   its screen (`displayType`), width and icon size. It can use `source-vector` if `simulator.json` there names
   `RobotoCondensed`.
2. `devices/<id>/strings.xml`, copied from another watch.
3. Its name in `../web/watchPanel.ts`.
4. A new screen width without vector fonts: add it to `WIDTHS` in `../tools/graph-font.py` and run that.

`npm test` checks that these agree. Then **run it in the simulator**: a build can succeed and still call something the
watch doesn't have. Give builds that run at the same time an output folder each, or the compiler mixes them up.

## Build and run

Run these in `watch-app/`. To build the files for a release, see [Releases](../docs/development.md#releases).

You need the [Connect IQ SDK](https://developer.garmin.com/connect-iq/sdk/) (install it with the SDK
Manager, with the vívoactive 4S device), Java, and a developer key. The Monkey C extension for VS Code
does the same steps from its command palette.

```sh
# Once: make a developer key
openssl genrsa -out developer_key.pem 4096
openssl pkcs8 -topk8 -inform PEM -outform DER -in developer_key.pem -out developer_key -nocrypt

# Build and run in the simulator
monkeyc -d vivoactive4s -f monkey.jungle -o bin/skerry-watch.prg -y developer_key -l 3
connectiq &
monkeydo bin/skerry-watch.prg vivoactive4s

# Unit tests, on a Mac. Close the simulator first
python3 ../tools/watch-tests.py --key developer_key
```

The script runs the tests a few at a time, as the simulator stops partway through all of them at once.

Without a tethered phone, the simulator shows "There is no data connection" for each message the app sends over the
phone link (the first hello goes out a second after start). Click OK.

## How it behaves

**Bluetooth to the boat** (the `signalk-skerry-watch` plugin)

- The app doesn't depend on Connect IQ confirming its Bluetooth profile (`onProfileRegister`): the vívoactive 4S
  on firmware 8.30 registers it but never says so. After 5 s without an answer it starts looking anyway.
- Looks for the boat for 10 s when the app starts, then once a minute while it isn't connected over
  Bluetooth. It looks for the plugin's service UUID `7fd80001-957a-4db0-a5ef-7d116f7d6ad0`.
- **Boat setting:** empty, it connects to the first boat it finds and saves that boat's name in the
  setting. After that it connects only to that name (in any case, spaces at either end ignored). Change or
  clear it in the Garmin Connect app.
- **The name is read from the boat** (characteristic `7fd80004-…`) after connecting and before anything
  else: Connect IQ doesn't always show a scan result's name, and the plugin's comes in the scan response. A
  name the scan does show (or its start, as it may be shortened) only rules boats out early. A boat whose name
  turns out to be another is left and skipped until the setting changes (at most 8 remembered), and the next
  one looked for at once. A failed read only leaves the boat, to be tried again at the next scan.
- Once it's the right boat: notifications on, then the same hello, heartbeat and bye as the phone link, in pieces of
  at most 20 bytes (`Framing.mc`), one write at a time.
- No word from the boat for 15 s: hello again. For 30 s: unpair and look again at once. A boat that can't be
  connected to is tried again at the next scan, a minute after the last one began, not straight away.
- Values for a Config the watch doesn't hold (the other link's came in last): hello again, to get it.
- **Handover:** while Bluetooth brings data, the phone link says bye and then stays quiet;
  anything the phone sends gets another bye (at most every 10 s) and is otherwise ignored. When Bluetooth
  goes quiet for 15 s or drops, the phone link starts again at once with hellos.
- **The phone link is kept alive while paused:** a heartbeat every 5 minutes, if the phone was answering. The phone
  may stop listening after 10 minutes without a word from the watch, so without this the fallback would be gone
  after 10 minutes on Bluetooth. After a bye the phone sends nothing until a hello.
- Bluetooth pairing doesn't outlast the app (a Connect IQ limit), and the vívoactive 4S (Connect IQ 3.3)
  can't bond, so any watch with the app can connect to the boat and read its values. The plugin accepts
  nothing from the watch but hello, heartbeat and bye.

**Phone link**

- Hello `H|3|vivoactive4s` a second after the app starts, then every 3 s until a Config arrives.
- Heartbeat `B` every 10 s after that. Bye `X` when the app exits (best effort), but only if the phone has
  answered at least once.
- Nothing is sent while the watch reports no phone connection.
- If nothing at all comes from the phone for 15 s, it goes back to sending hellos. Heartbeats from
  a watch the phone doesn't know are ignored, so after a restart there only a hello brings the data back. Every
  hello is answered with a Config, so an extra one is harmless.
- One message in flight at a time; a send whose callback never comes is given up after 15 s.

**Messages**

- Values whose `configId` differs from the Config held are ignored. A new Config clears the old values.
- A page whose `label,unit` pairs don't match its layout (or with an unknown layout) shows
  "Can't show this page". The slots after it still line up.
- A Config with a version other than 3 shows "Update needed". Version 3 added the course page and the
  Route message; version 2 the three-value page and true wind on the dial.
- A Route (`R|routeId|points`, over either link) replaces the one held; it is kept across Configs. A route
  whose points can't all be read, or with more than 60, is kept with none ("No route" on the map).
- A Trail (`T|trailId|points`) is read and kept in the same way. It is drawn only when its id is the one in the anchor
  page's fourth entry.
- An anchor page may have more `label,unit` pairs than the 5 the app knows: a newer sender's extra entries are left alone.
- At most 8 pages are kept.

**Drawing**

- Swipe up or down between pages; it wraps around. The page dots show along the rim on the left for 2 s after a
  page change, then make room; none with one page.
- One look for every page: a large bold value, up to two small ones under it, and grey units and labels, in Roboto
  Condensed. Some watches have it as vector fonts, the others get bitmap fonts made by `tools/graph-font.py`. A label with
  letters those lack uses the watch's own font.
- A value too wide for its place is drawn a size smaller. Its leading number is large and anything after it (`S` in
  `38° S`) small, with the unit.
- An em dash (no value) is drawn as a grey bar.
- Two values: an arrow by the lower label when that value has risen or fallen by more than 3 % over the last 10
  minutes, from what the watch has received since the app opened.
- One large, two small: the first value large on top, the other two side by side under it.
- Wind dial, bow up: red and green sectors 20° to 60° off the bow and two markers of the same shape, A in orange at
  the apparent wind angle and T in light blue at the true (the numbers after `@`). The apparent wind speed is the
  only number, in the middle. The apparent angle and the true wind speed stand under it, in their markers' colours,
  when they have a label in the Config. Without them, a faint outline
  of the boat, bow up, stands behind the speed; its line stops over the digits. No outline when the screen is dimmed. No marker without its angle. It has no compass ring, whose north-up "up" would clash with the bow-up angles.
- The active polar's target angle, when the sender has one, is a white line on each tack: the beating angle upwind, the
  running angle downwind. It is for the true wind: T fits over it, and is green within 5° of it. The change at 90° waits
  for five Values in a row, so the lines don't jump on a beam reach.
- After 12 s with no Values (or Config), every value turns into a grey em dash and the bottom says
  "No data 12 s", counting up while there is room. With status 1 it says "No boat". 12 s rides out one stalled phone
  send (given up after 5 s, then the next is sent); at 5 s each of those blanked the screen.

**Anchor page** (layout `6`)

- Entries as in the protocol's "Anchor page". North is always up. The anchor is in the middle, and the ring around it is the alarm radius, with its
  length in a gap in the ring. The boat is a chevron turned to its true heading, or without one with the bow towards the anchor, with a line to
  the anchor and its trail behind it. The newest third of the trail is lighter.
- The distance stands on the other side of the anchor from the boat. It moves only when the boat is well past the
  middle, so it doesn't jump with the boat straight east or west.
- State 2: the ring and the distance are orange. State 3: the ring is red, and the distance has a red field behind it
  with "OUTSIDE". The boat stays on the screen however far off it is.
- Entry 5 is drawn as it is, in orange. Without a radius there is no ring, without a position no boat.
- State 0: "Anchor up" and a hint. No data or no boat: a dash, and the strip says which.
- A tap does nothing.
- When the state becomes 3, the watch buzzes three times and goes to the anchor page, whichever page is up. It buzzes
  once, until the boat has been back inside, and at most once a minute. Lost values change nothing. Only while the app is open
  and gets values: it is a help, not the alarm.

**Course page** (layout `5`)

- Entries as in the protocol's "Course page". The turn at the next point is an arrow at the top of a line, by the
  angle after `@`, drawn at most 120°. The boat comes up the line over the last nautical mile (entry 7).
- Beside the line the minutes, large, and the distance. In the last 2 minutes the arrow turns green to starboard or
  red to port, and the course after the turn takes the minutes' place. When no leg follows: a ring with a dot
  instead of the arrow, and the minutes stay.
- No time to the point, as while it falls behind: the distance is large instead. No time for 2 minutes, and farther
  away than when it stopped: an orange arrow to the point, the distance and the name, until there is a time again.
- No course set (every entry `—`): "No course" and a hint. No data or no boat: a dash, and
  the strip says which.
- **Tap** (or the upper button): the route map on the whole screen, north up. Only the planned
  route is drawn, dark grey as far as the boat has come along it and white from there, with no line from the boat:
  the map has no land. The next point is an orange ring, the destination a ring with a dot, each with its name where
  it covers the least of the route; the boat a chevron turned to its true heading (a
  dot without one). The boat is kept within a quarter of the route's size of it, so one far off the line never
  pushes the route to a dot. At the bottom the arrival time and the distance left. "No route" when there is none or
  entry 11 names another route. Another tap, a swipe to another page, or 10 s goes back.
- No compass ring on this page: the line and the numbers need the space.
- Glance and always-on show the next point and the distance to it.

**History graph**

- **Tap a value** on a one, two or three-value page (or press the upper button for the first that has a graph): its last hour as a
  curve to the edges of the screen, filled below, blue for a depth and grey for the rest. The highest and lowest
  have a dot and their value. Angles have no graph.
- Swipe up or down for 1, 6 or 24 hours; the watch remembers the choice for each value. Another tap, Back or
  20 s goes back.
- **Without a touch screen** (Forerunner 255) the upper button goes on to the next value's graph, and closes the last.
- A gap is dashed. When there is nothing older, the curve starts where the data does and the text says
  `LAST 12 MIN`. "No history" when there is none or no answer in 12 s.

**Values in a zone**

- A number the sender marks is orange for a warning and red for an alarm. Its label also gets a frame for a warning and a
  filled plate for an alarm, as night mode and the dimmed screen have no colours to tell them apart.
- On the graph only the label is marked: the number keeps the curve's colour. The glance has no marks.
- No buzz. Nothing is marked while the screen says "No data" or "No boat".

**Compass ring**

- Optional, off by default. Choose it in the Garmin Connect app (the app's settings) or on the watch:
  touch and hold the screen for the menu (on the 4S, holding the lower button works too). **North up**: ticks every 10° and N, E, S, W stand
  still, and a white marker on the rim moves to the boat's heading. **Watch compass**: the watch's
  own compass turns the ring so N points to real north, and the marker shows where the bow points.
  Without a compass reading it falls back to north up.
- AIS targets, when the sender has them: dots at the rim that point at the ships. Only with **Watch compass**
  and a compass reading, as a dot on a ring that stands still would point somewhere else. Nearby is a small
  hollow dot, approaching a filled one (orange), danger the largest (red). In night mode all are red, danger the
  brightest. Ticks and letters give way to them; the bow marker stays on top.
- The heading comes after the last slot of each Values.
  No heading, or no data for 12 s: the ring stays, without the marker.
- Not on wind dial, course or anchor pages: their rim already holds their own marks. On two-value pages the
  divider stops short of the rim, clear of E and W.
- Ticks and letters give way to the page dots while those show, and to the strip at the bottom.
- Watch compass: the app reads the compass 10 times a second and redraws when it has turned a degree. It stops while
  the screen is dimmed or off (AMOLED), and the ring is north up until the first reading after that.
  The raw reading swings tens of degrees with the watch at rest (less after calibrating, but still a
  lot), so the ring shows a running average of the direction that settles about a second after a turn.
  The vívoactive 4S refreshes its heading about 8 times a second when asked this way; its compass
  events come only once a second, which felt sluggish. The faster reading, and the magnetometer
  request that keeps the sensor running, are on only in this mode. The bow marker still moves once a
  second, with the boat's data.
- The boat's heading and the AIS bearings arrive magnetic, and the watch's compass has true north: in watch-compass
  mode the variation the sender gives is added to both. A sender or server without it leaves them off by the local
  variation (about 6° in Sweden). North up, the marker stays at the magnetic heading.
- The watch-compass mode needs the Sensor permission.

**Night mode**

- The whole app in reds, with a muted green to starboard: Off, On or Auto, in the Garmin Connect app (the app's settings) or in
  the watch's menu (touch and hold the screen). Garmin doesn't tell apps on these watches when the watch's own night mode is on.
- Auto is red while the sun is more than 6° below the horizon, the end of civil twilight. Sunset is too early: in Stockholm at
  midsummer it is light for an hour and a half after it. Where it never gets that dark, it never turns red. The watch looks once
  a minute, and changes without a buzz.
- For Auto the watch only needs to know roughly where it is, and doesn't start the GPS for it. It takes the last position it
  had, else the place its weather is for, else the one it used last. Without any of them it keeps the day's colours, and the
  menu says "Needs a GPS position". Recording a sail gives it one.
- Up to version 0.1.1 it was only on or off. On stays on after an update.

**The strip at the bottom**

- The same place on every page, for what the app itself has to say. No page draws in it, also when it is empty.
- The mark says whether it records. The word beside it is the first of these that is true: "Unsaved", "No data", "No boat",
  "GPS…", the time recorded. "No data" has for how long when there is room, so not beside a mark.
- The rings are open there: S and the lowest ticks are left out. A wind marker, the bow marker or a ship that would stand
  in it moves in towards the middle, and still points the right way.

**Recording a sail**

- **Record sail** in the menu. It waits for a usable GPS position (an empty red ring and "GPS…" at the bottom), buzzes and starts.
  A sailing activity with the watch's own track, speed over ground, distance and heart rate, and the boat values in
  the protocol's "Values for a recording". A value gets its graph when it first comes.
- The boat values have a gap while the boat is out of reach or a value is too old. The recording itself goes on.
- A red ring with a dot in it and the time in hours and minutes stand at the bottom of every page, in the strip below.
- **Stop recording** in the menu, or Back, opens a menu: keep recording, save or discard. Discard asks once more. There is no
  pause. Swipes and taps work as usual, so nothing on the screen can stop it by mistake.
- After saving: the track, from a ring to an orange dot, with the distance and the time. A swipe shows the average and
  highest wind, the average speed over ground and the least depth, as far as there are values. A tap or Back closes it. "Saved" is in the strip.
  The track is from the watch's own GPS, like the activity's, at most 120 points. Without one (less than 100 m across)
  the distance and the time are larger. "LOW BATTERY" at the top when that is why it ended.
- It is saved when the app closes, and when the battery is down to 5 %. When the watch can't save, the summary says "Not saved"
  and every page after it "Unsaved", with an orange exclamation mark, and the menu offers to try again.
- Not in the demo, and the demo can't start while it records.
- Over the phone link, and with a plugin that doesn't know about recordings, only what the watch measures itself is recorded.

**Demo**

- For someone without a boat nearby: **Demo** in the watch's menu, only while nothing has come from a boat or the phone.
  It never starts by itself. Back, or **Stop the demo** in the menu, ends it.
- Five minutes of made-up sailing, over and over, with one page of each kind. The depth is in a warning zone for about
  20 seconds, two minutes in.
- Every page says **DEMO**, in night mode and on a dimmed screen too, so that no value is taken for a real one.
- It has a model of its own, so its values never reach the glance, and what you change in it (night mode, compass ring,
  graph span) isn't saved. The watch doesn't buzz.
- The watch goes on looking for the boat, and its own pages take over when it's found.

## Glance and always on

These need more than the 4S has:

- **Glance** (all watches but the 4S). Skerry shows in the watch's glance list; a tap opens the app. The glance doesn't
  ask the phone or the boat for anything: it shows up to three values as they were when the app was last closed, with
  how long ago that was ("12 min ago"). They are the ones chosen in the plugin's web app, else the heading and the
  first page's first two values. A new choice shows once the app has been opened within reach of the boat and closed.
- **Always on** (AMOLED screens). When the watch dims the screen, the app stays on it and draws the current page in dark grey (dark
  red in night mode) with thin digits, without the compass ring. The wind dial shows only the apparent wind's
  speed, and its angle if the page has that as a number, the course page only the next point and the distance, and the
  anchor page the distance, the ring, the anchor and the boat. Garmin allows 10% of the pixels to be
  lit, so values on a page of several are a size smaller. Everything moves up to 8 pixels, a step each
  minute, against burn-in.

Whether the vívoactive 6 has a compass, for "Watch compass" mode, is still to be checked on the
watch.

## Open items

- Try Auto night mode on a real watch: that it knows a position without a recording.
- Try the redrawn always-on screen on a real vívoactive 6.
- Alarms come in a later version.
