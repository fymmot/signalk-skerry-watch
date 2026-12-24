# Watch protocol

What a sender and the watch app say to each other. This is the one description of it: change it here together
with the plugin (`src/format/`), the watch app (`watch-app/source/Protocol.mc`) and the phone app.

There are two senders, and both send **the same strings**:

| Sender | How |
| --- | --- |
| The `signalk-skerry-watch` plugin | From the Signal K server over Bluetooth LE, with no phone. |
| A phone app | From the phone through Garmin Connect. Works away from the boat, with 1 to 3 s of delay. |

The watch app **only draws text it receives**. It does no unit conversion, no rounding and no Signal K parsing:
every value arrives formatted, with its label and unit.

## Messages

One short UTF-8 string per message, fields separated by `|`. Over the phone relay, each string is one Connect IQ
message; over Bluetooth it is split into pieces (see [development.md](development.md#bluetooth-protocol)). Protocol version: **3**. Version 3 added the course page and the Route message; version 2 the three-value
layout and true wind on the dial. The anchor page and the Trail message came after version 3 without a new one. Nothing speaks an older version any more.
What can change without a new version is under [Compatibility](#compatibility).

### Compatibility

People update the plugin, the watch app and the phone app at different times, so each must work with older and newer
versions of the others.

**The version** goes up only when an older watch app would show something wrong. A watch app shows no pages from a version
it can't read, and says which side to update. A watch app that reads a new version goes on reading the older ones, down to
`OLDEST_VERSION` in `Protocol.mc`.

**What can be added without a new version:**

- A new message, with a letter of its own.
- A new field, last in a message.
- A new entry in Values, last of all: after the levels.
- A new layout, or more entries on a page. Both must write a `label,unit` pair for every entry in Config, empty or not, as
  that is how a watch app that doesn't know the page finds the next page's values. `5` alone always means 11 entries: a
  course page with more writes the pairs.
- A new layout, unit or optional field in the settings document. Raising `schemaVersion` takes a step in
  `src/settings/convert.ts`.

**What every reader does:**

- Ignores a message it doesn't know, fields after the last one it knows, and extra parts in a point, target or mark.
- Shows the other pages when it doesn't know one, and counts that page's entries.
- Counts the entries of pages past the eight it shows.

`fixtures/release-0.1.0.json` holds what the first release sends and stores. Tests in all three read it, so never change
it. When a later release adds something, add a file for that release.

### From the watch

| Message | Shape | When |
| --- | --- | --- |
| Hello | `H\|3\|deviceModel` | When the app starts, **and again every few seconds until a Config arrives** |
| Heartbeat | `B`, or `B\|1` while it records | Every 10 s while the app is open, and at once when a recording starts or ends |
| History request | `G\|configId\|entry\|hours` | When a value is tapped, over Bluetooth only (see [History](#history)) |
| Bye | `X` | When the app exits |

- **Repeat the hello.** A sender sends nothing to a watch app it hasn't heard a hello from, and a heartbeat
  doesn't count as one. A hello sent before the sender was running, or lost on the way, would
  otherwise leave the watch waiting forever. The sender answers every hello with a Config, so repeats are
  harmless. Stop repeating once a Config has arrived; send a new hello if the app restarts.
- **Keep the heartbeat going.** The plugin ends a watch's session after **30 s** without a word from it. The phone's
  relay stops itself after **10 minutes** (a hello also counts), and has to be switched on again on the phone.
- **Recording.** `B|1` asks for the boat values that go into a recording, last in Values (see
  [Values for a recording](#values-for-a-recording)), and `B` says they are no longer needed. The watch sends `B|1` from
  when it starts to look for its GPS position, and again soon after a hello. A sender that doesn't know the field takes it
  for a plain heartbeat; the recording then has only what the watch measures itself. While the phone link is paused
  its heartbeat is a plain `B`.
- `deviceModel` is free text the sender shows as the connected watch, for example `vivoactive4s`. Keep `|` out of it.
- The version in the hello is the newest the watch app reads. An older one than 3 gets no Config from the phone app. A newer
  one does, and decides itself whether it can read it.
- **The app's version.** Over Bluetooth only, the hello ends with the watch app's version: `H|3|deviceModel|0.1.0`. It
  is optional. The phone link leaves it out, as phone app 1.30 and older take everything after the second `|` for the model.
- After a bye the sender stops sending to that watch until its next hello.

### To the watch

| Message | Shape | When |
| --- | --- | --- |
| Config | `C\|3\|configId\|pages` | After each hello, and after every settings change |
| Route | `R\|routeId\|points` | After each Config, and whenever the route the course page draws changes |
| Trail | `T\|trailId\|points` | After each Config, and when the trail on the anchor page changes |
| Glance | `S\|configId\|glance` | After each Config, and every 10 s, when values are chosen for the watch's glance |
| History | `G\|configId\|entry\|hours\|kind\|high\|low\|minutes\|points` | The answer to a history request |
| Values | `V\|configId\|status\|values` | Once a second while the watch app is talking (twice with the plugin's fast updates) |

**Config.** `pages` lists the pages in order, separated by `;`. A page is its layout code followed by
`label,unit` for each of its slots, all separated by `,`:

| Layout | Code | Slots |
| --- | --- | --- |
| One value | `1` | 1 |
| Two values | `2` | 2 (top, then bottom) |
| Wind dial | `3` | 4: apparent wind speed, apparent wind angle, true wind speed, true wind angle |
| One large, two small | `4` | 3: the large value on top, then the small one on the left, then the small one on the right |
| Course | `5` | none in the Config: the page is written `5` alone. It takes 11 entries in Values (see Course page) |
| Anchor | `6` | one empty `label,unit` for each of its entries in Values, 5 now: `6,,,,,,,,,,` (see Anchor page) |

The wind dial is bow up. The two wind angles are markers on its scale, lettered A (apparent) and T (true); the apparent
wind speed is the large value in the middle. The apparent wind angle and the true wind speed can stand under it as
small values, when the settings ask for them (`showNumber`). One that doesn't has an empty label and unit in the
Config, `3,AWS,kn,,,,,TWA,`: the watch then draws no number for it. Its entry in Values is sent all the same, for the
marker.
The red and green sectors are 20° to 60° off the bow. The polar's target angle, when there is one (see Values), is a white
line on each tack, and the T marker is green within 5° of it. The target changes from beating to running at 90°, so the
watch follows such a jump only after five Values in a row.

The example settings give:

```
C|3|7|3,AWS,kn,,,,,TWA,;2,SOG,kn,DEPTH,m;4,BATTERY,%,VOLTAGE,V,AMPS,A
```

- At most **8 pages**. A Config with no pages (`C|3|8|`) is possible: show an empty state.
- A **label** is at most 8 characters, in capitals, and never contains `|`, `;`, `,` or `@`.
- A **unit** is at most 8 characters, such as `kn` or `°F`, never contains a separator, and may be empty (no
  unit shown). Draw it as text; don't interpret it.
- A Config with the same `configId` but other units means the boat's unit preferences changed. Stay on the
  page, and drop the values until the next Values message.
- The number of `label,unit` pairs always matches the layout (none for the course page, 5 or more for the anchor page).
  Treat a page that doesn't as unreadable.
- At most **one course page** and **one anchor page**.

**Values.** One entry per slot, for every page in Config order, separated by `,`. A course page puts its 11
course entries where its slots would be:

```
V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2
```

- **Match `configId`.** Ignore Values whose `configId` isn't the one in the Config you hold; a new Config is
  on its way.
- **`status`**: `0` the sender has a live connection to the boat; `1` it has lost it (every value is then an em
  dash). The plugin runs on the boat's server, so it always sends `0`. Show the difference, for example a small "no boat" mark.
- **Em dash `—`** means no value: the path has none, or it is older than its maximum age. Draw it as it is.
- **Decimal separator** is always `.`, whatever the phone's language.
- **Wind angle with side**: the text is `38° S` (starboard) or `12° P` (port), and `0°` at zero. On a
  **dial page only**, both angle slots (the second and the fourth) carry the angle after `@`, in whole
  degrees, positive to starboard: `38° S@38`, `12° P@-12`. Split on `@`, draw the text before it, and
  place the marker with the number. An angle on any other page arrives without `@`.
- **Heading for the compass ring**: after the last slot, the sender adds one more entry: the boat's
  magnetic heading (`navigation.headingMagnetic`) in whole degrees, `0` to `359`, or `—` when there is
  none or it is older than 10 s. A boat with only a true heading gets it from that and the variation, or the true
  heading as it is when there is no variation. It is sent whatever the pages hold, and with no pages it is the only
  entry: `V|8|0|212`. A sender that leaves it out sends exactly the slots; a watch app without a ring
  reads only its slots and never sees it.
- **AIS targets for the compass ring**: after the heading, the sender adds one more entry: up to 5 targets
  as `bearing:level`, separated by `/`, or `—` for none: `V|7|0|5.8,12.4,212,150:3/245:2/20:1`.
  `bearing` is whole degrees, magnetic, from the boat to the target. `level` is `3` when the server's
  CPA plugin raises its alarm, `2` when it warns, `1` for a target it doesn't flag that is close: within 1 nm, or
  the distance set in `ais` in the settings. `ais` can also leave out the `1`s, or all targets (`—`).
  Sorted by level, then distance. A heading of `—` comes first when there are targets but no heading.
  The CPA plugin's word for each vessel is `collisionAlarmState` in its `navigation.closestApproach`. A vessel not
  heard from for 6 minutes is left out. The entry is sent whatever the watch's ring setting, which the sender
  doesn't know; the watch shows the targets only while its own compass turns the ring.
- **Target angle for the wind dial**: after the AIS targets, one more entry: the active polar's best true wind angle
  in this wind, beating or running, as whole degrees off the bow, `1` to `179`, the same for both tacks:
  `V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212,—,43`. It is Signal K's `performance.targetAngle`
  without its sign, which a polar plugin publishes, or the boat's instruments. A sender without AIS targets sends `—`
  for them, and `—` for a heading it doesn't have. It is left out without a dial page, and when there is no target or it
  is older than its maximum age. The plugin sends it; the phone app doesn't yet.
- **Magnetic variation**: after the target angle, one more entry: `navigation.magneticVariation` in whole degrees, east
  positive: `V|7|0|…,212,150:3,43,6`, with `—` for the entries before it that are missing. The heading and the AIS
  bearings are magnetic, while the watch's own compass and the route map have true north: the watch adds the variation
  to them there. It is left out when the server has none, and the watch then adds nothing. A watch app that doesn't
  know the entry ignores it. The plugin sends it; the phone app doesn't yet.
- **Values in a zone**: after the variation, one more entry: the values to mark, as `entry:level` separated by `/`:
  `V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,1.9,22,13.1,-4.2,212,—,—,6,5:2/6:1`. `entry` counts the entries of Values from
  0, those of a course or an anchor page too. `level` is `1` for a value in an `alert` or `warn` zone and `2` for one in an
  `alarm` or `emergency` zone, by the path's `meta.zones` on the server and the value in its own unit, before rounding.
  `lower` belongs to a zone and `upper` doesn't. Where zones overlap the worst one counts, whatever their order; the
  server's own notifications go by the first one in the list. A value sent as `—` is never marked. The plugin also
  skips a number the wind dial doesn't show; the phone app may send one, and the watch has nowhere to draw it. The entry
  is left out when there is nothing to mark. Both senders send it, and
  `fixtures/watch-zones-v1.json` holds the cases they must agree on. The watch doesn't buzz for it.
- **Values for a recording**: after the values in a zone, one more entry, only while a watch records. See
  [Values for a recording](#values-for-a-recording).

### Values for a recording

The watch records a sail as a Garmin activity. The track, the speed over ground and the heart rate are its own. The boat
values come as the last entry of Values, `number:value` separated by `/`, or `—` when there are none:
`V|7|0|5.8,12.4,212,—,—,6,—,1:5.8/2:10.9/6:12.4`.

| Number | Value | Unit | Signal K path |
| --- | --- | --- | --- |
| 1 | Boat speed through water | kn | `navigation.speedThroughWater` |
| 2, 3 | True wind speed | kn, m/s | `environment.wind.speedTrue` |
| 4, 5 | Apparent wind speed | kn, m/s | `environment.wind.speedApparent` |
| 6, 7 | Depth | m, ft | `environment.depth.belowTransducer`, or `belowKeel`, or `belowSurface` |

- The unit is the one the server's settings give the path. With any other unit it is the first one in the table.
- One decimal, with `.`, and no unit in the text.
- A value that is missing or too old is left out. The watch then records a gap, not the last value. It does the same when
  Values stop coming.
- The depth comes from the first of its three paths that the boat has, and stays there.
- They are the same whatever is on the pages. With several watches they are sent to all while one of them records.
- The numbers are the same as in `watch-app/resources/fitcontributions.xml`, as Garmin wants the name and unit of each value
  built into the app. Never give a number another meaning. The watch passes over numbers it doesn't know.
- The plugin sends them; the phone app doesn't yet.

### Course page

The course page follows the boat's active course on the Signal K server: a destination, or a route being
followed. Its numbers come from the server's **course provider** (the bundled *Course Data provider* plugin,
which publishes `navigation.course.calcValues`), so the page can be added only where the server has one (see
"Offering the course page" below). It can be on the watch while no course is set: it then shows that none is.

A course page contributes these **11 entries** to Values, in this order. Any of them is `—` when unknown; all
are `—` when no course is set or the status is `1`.

| # | Entry | Example | What it is |
| --- | --- | --- | --- |
| 1 | next | `KALVHOLMEN` | The next point's name (see Names) |
| 2 | dist | `0.8` | Distance to the next point: a number alone is nautical miles, any other unit follows an `@`, `1.5@km` (see Distances) |
| 3 | ttg | `8 min` | Time to the next point: `8 min`, or `1 h 05` from 60 minutes on. `—` past 99 h |
| 4 | turn | `62° S@62` | The turn at the next point, from the leg the boat is on to the leg after it, as a dial angle: text, `@`, signed whole degrees, positive to starboard. `—` when no leg follows (a single destination, or the route's last point) |
| 5 | then | `128°` | The course of the leg after the turn, three digits, magnetic; `128°T` when the variation is unknown. `—` with entry 4 |
| 6 | brg | `-18` | Where the next point lies from the bow: signed whole degrees, positive to starboard, −179 to 180 |
| 7 | ring | `80` | Entry 2 as a share of 1 nm, `0` to `100` (capped), for the line the boat comes up as the point comes closer |
| 8 | dest | `SANDHAMN` | The destination's name: the route's last point, else the route's name, else `END`. For a single destination, the same as entry 1 |
| 9 | eta | `16:04` | Arrival at the destination, the sender's local time, 24 h, seconds dropped (not rounded) |
| 10 | left | `10.0` | Distance left to the destination along the route, nautical miles, written as entry 2 |
| 11 | pos | `4:3:512:388` | For the route map: `routeId:next:x:y`. `routeId` names the Route message it belongs to, `next` is the index in that message's points of the next point, `x:y` the boat in the same frame (may be outside 0–1000) |

The watch draws the turn from entry 4 as an arrow at the top of a line (the destination's mark when entry 4 is `—`)
and the boat on that line from entry 7. Beside it is entry 3, large, over entry 2. In the last 2 minutes the arrow
turns green to starboard or red to port, and entry 5 takes entry 3's place. While entry 3 is `—`, as when the point
falls behind, entry 2 is large instead. When entry 3 has been `—` for 2 minutes and entry 2 has grown since, the boat
is moving away: an orange arrow by entry 6 shows where the point lies from the bow, with entries 1 and 2 under it,
until entry 3 is back. That is no alarm: being off the line is normal inshore. So a sender must send `—` for entry 3
while the boat isn't closing on the point.

A tap shows the route map (Route message plus entry 11, north up) with entries 8, 9 and 10; another tap, or 10 s,
goes back. It draws only the planned route, dark as far as the boat has come along it, and the boat where it is.

**Route** `R|routeId|points`: the route's shape for the map. `points` are `x:y` pairs separated by `/`, the
route's points in the order the boat sails them (reversed when the route is followed in reverse), at most 60,
in a frame of 0 to 1000 with north up (`y` grows southward). `R|0|` means no route. `routeId` is the sender's
own counter, starting at 1, raised whenever the points change; a Values entry 11 whose `routeId` isn't the
one the watch holds means a new Route is on its way. A single destination is sent as a two-point route: where
the course started (the course's previous point, else where the boat was when the destination was first seen,
kept so the route doesn't move with the boat) and the destination. While a route's points are still loading,
the sender treats the course as a single destination, then sends the whole route.

**How the senders compute the entries.** The phone app and the plugin must give the same text for the same input;
`fixtures/watch-course-v1.json` in the plugin (copied to the phone app) holds input and expected output.

- Inputs: the Course API's `nextPoint`, `previousPoint` and `activeRoute`, the route resource's points
  (GeoJSON, `[lon, lat]`; names from `feature.properties.coordinatesMeta[i].name`),
  `navigation.course.calcValues.distance`, `.timeToGo`, `.bearingTrue`, `.bearingMagnetic`, and
  `navigation.position`, `.headingMagnetic`, `.headingTrue`, `.magneticVariation`, `.speedOverGround`.
  `activeRoute.pointIndex` counts in the order the boat sails. Values older than 10 s count as missing; the
  variation never does.
- **Names**: upper case (locale-independent), each of `| , ; @ / :` and control characters becomes a space,
  runs of spaces become one, trimmed, cut to 14 characters, trimmed again. Entry 1 falls back to
  `WP <pointIndex + 1>` on a route, `WAYPOINT` otherwise.
- **Distances** (entries 2 and 10): metres / 1852, one decimal (half away from zero, as for slots); when that
  reads 10 or more, no decimals. When `auto` for `navigation.course.calcValues.distance` is another unit than
  nautical miles, the same rounding in that unit, then `@` and the unit: `1.5@km`. Entry 7 stays a share of 1 nm.
- **Rounding** of whole numbers (entries 3, 6, 7, 11, and degrees in 4 and 5): `floor(x + 0.5)`.
- **Bearings between points**: initial great-circle bearing. The leg the boat is on runs from the route's
  point before the next one (for the first point, the course's previous point, else the boat) to the next
  point. Entry 5 is the following leg's bearing minus the variation, folded into 0–359.
- **Entry 6**: `bearingMagnetic − headingMagnetic` when both are there, else `bearingTrue − headingTrue`,
  folded into (−180, 180].
- **Entries 9 and 10**: distance left = entry 2's metres plus the great-circle lengths (haversine, Earth
  radius 6 371 000 m) of every leg from the next point to the last. Arrival = now + distance left / speed
  over ground; `—` below 0.25 m/s or past 99 h.
- **Turn** (entry 4): the following leg's bearing minus the leg-in's bearing, folded into (−180, 180], rounded;
  `0°@0` when that is 0.
- **Frame**: `lat0` = the middle of the points' latitude span; `x = lon · cos(lat0)`, `y = −lat`; scaled so
  the longer side spans 1000, centred, each rounded. All points the same: `500:500`. Over 60 points: keep the
  first, the last and every `k`-th, `k = ceil(n / 60)`; entry 11's `next` is then the first kept point at or
  after the real next one.

**Offering the course page.** The phone app's and the plugin's page editors offer the course layout only when the
server has a course provider, whether or not a course is set now:

- `GET /signalk/v2/features?enabled=true` lists `course` in `apis` and an enabled plugin with id
  `course-provider`; or, where that endpoint is missing or lists no such plugin,
- `GET /signalk/v1/api/vessels/self/navigation/course/calcValues` answers with at least one value that has a
  `$source` (another course provider).

A course page that is already saved stays editable everywhere, with a note when the server has no course
provider; the watch then shows that no course is set.

### Anchor page

The anchor page shows what an anchor alarm plugin on the server does: `signalk-anchoralarm-plugin` or
`hoekens-anchor-alarm`. The plugin watches the boat and raises the alarm; the page only shows it, and neither the watch
nor the sender can change anything. The watch buzzes when entry 1 becomes `3`, while its app is open.

An anchor page contributes these **5 entries** to Values, in this order. A newer sender may add more after them: it then
writes as many empty `label,unit` pairs in the Config, so the watch takes the number of entries from there. That is
also why the page isn't written `6` alone: a watch app that doesn't know the layout shows "Can't show this page", and
the pages after it still line up.

| # | Entry | Example | Meaning |
| --- | --- | --- | --- |
| 1 | state | `1` | `0` the anchor is up, `1` the boat is inside, `2` inside but close to the edge, `3` outside |
| 2 | distance | `23`, `75@ft` | From the anchor to the GPS antenna, a whole number: metres, or feet with `@ft` |
| 3 | radius | `35 m`, `115 ft` | The alarm radius, finished text. `—` when there is none, or the area isn't a circle: draw no ring |
| 4 | position | `4:225:617` | `trailId:x:y`: the boat on the map. `—` when it isn't known: draw no boat |
| 5 | note | `No GPS position` | What is wrong, to draw as it is. `—` when nothing is |

- With the anchor up, all but the first are `—`. All five are `—` when the status is `1`.
- **The map** has the anchor at `0:0` and north up: `x` grows to the east and `y` to the south, and 1000 is the alarm radius.
  Without a radius, 1000 is a round number of metres that holds everything, and it only grows until the anchor is raised or
  moved.

**Trail.** Where the boat has been since the anchor was dropped, in the same frame as entry 4:

```
T|4|-300:500/-250:540/-200:560
```

- At most 40 points, oldest first. `T|0|` when there are none.
- Draw it only when its `trailId` is the one in entry 4. The id changes with the frame, when the anchor or the radius does.
- It takes the place of that second's Values.

**How the entries are made** (`src/anchorSource.ts`, `src/format/anchor.ts`; `fixtures/watch-anchor-v1.json`):

- Inputs, all under `navigation.anchor`: `position` (null or missing: the anchor is up), `currentRadius`, `maxRadius`, `warningRadius` (only
  `signalk-anchoralarm-plugin`) and `watchZone` (only `hoekens-anchor-alarm`); `navigation.position`; and the
  notification `notifications.navigation.anchor`. `currentRadius` and `navigation.position` count for 10 s. The others are sent only
  when they change, and never grow old.
- **State**: with a distance and a radius, `3` when the distance is larger. `2` when it is past `warningRadius` if that is set and
  smaller than the radius, else past 90 % of the radius. Without one of them, `3` when the notification
  says the boat has left the area, else `1`.
- **Position**: the plugin's distance, in the direction of the boat's position from the anchor, so that the boat and the number
  agree about the edge. Left out when the position is more than 10 m off that distance: the plugin has ignored it as a
  jump.
- **Note**, the first that is true. Without a distance: `GPS jump ignored` when the plugin says so, `Alarm not running` when the boat has a position, else
  `No GPS position`. With one: `No alarm set` without a radius, unless the area is another shape; `GPS jump ignored`;
  `Check anchor app` for any other notification that isn't about the distance.
- **Feet** when `auto` for `environment.depth.belowTransducer` means feet: Signal K has no unit preference for the anchor's own
  distances.
- **Trail**: from the server's Track API, read again every 30 s while a watch is connected:
  `GET /signalk/v2/api/tracks?contexts=self&duration=PT24H&resolution=PT60S&simplify=true&epsilon=2`, or the same query
  through the plugin API. Senders record nothing themselves and ask no other source: without a recorded track there is no
  trail, and the rest of the page works as usual.
  - Neither alarm plugin says when the anchor was dropped, so the stay is the latest part of the track within 1.5 of the
    map's radii of the anchor, or 1.25 times the boat's distance if that is more.
  - Of those, a point for each move of 2 m, or 6 % of the map's radius if that is more.

**Offering the anchor page.** An editor shows the layout to everyone, and choosing it always opens it. A new anchor page can
be saved only when the server has an anchor alarm. Without one the editor says on that page which plugins to turn on, or
that it couldn't reach the server. It asks again every few seconds and when someone comes back to it, so the layout
doesn't have to be chosen again.

- `GET /signalk/v2/features?enabled=true` lists an enabled plugin with id `anchoralarm` (`signalk-anchoralarm-plugin`) or
  `hoekens-anchor-alarm`. A plugin that is installed but turned off doesn't count, even if its values are still there.
- Only on an older server without that list: `GET /signalk/v1/api/vessels/self/navigation/anchor` answers with at least
  one value that has a `$source`.

With both enabled, the editor warns: they write to the same paths, and the page can't tell them apart. A saved anchor
page stays editable everywhere, with a note when the server has no anchor alarm.

The phone app has the page too, from the version after 1.29. An older one can't read a settings document with an anchor
page, and sends the watch nothing.

### History

A tap on a value of a one, two or three-value page shows its last hours as a graph. The watch asks for it, and the
sender answers with one message:

```
G|7|5|1                                          the watch: entry 5 of Values for Config 7, the last hour
G|7|5|1|1|14.2|8.6|60|52/55//61/100/…/0/48       the answer
G|7|5|1|0|—|—|0|                                 the answer when there is no history
```

- `entry` counts from 0 in Values, course and anchor entries included. Those have no graph. `hours` is `1`, `6` or `24`.
- `kind` is `1` for a depth, which the watch draws as water, else `0`.
- `high` and `low` are the highest and lowest value in the span, formatted as the value itself. They are the true
  extremes, not those of the averages the curve is made of.
- `minutes` is how far back the graph goes: the whole span, or less when there is nothing older.
- `points` are 60 whole numbers separated by `/`, evenly spaced with the newest last: 0 at `low`, 100 at `high`. An
  empty one means no data there. Exactly one is 100 and one is 0; when `high` and `low` read the same, all are 50.
- **Every connected watch gets the answer.** Ignore one that doesn't match the entry and span you wait for.
- An angle has no graph, as it jumps between 359° and 0°.
- Both senders answer, and give the same graph: from the server's History API and from what they have seen of the
  value themselves. A sender may not answer, as older ones don't; the watch app gives up after 12 s. A
  sender or watch app that doesn't know the message ignores it, so the protocol version is still 3.

### Glance

The values chosen for the watch's glance (`glance` in the settings). It comes only when some are chosen; without it the
watch app chooses by itself: the heading and the first page's first two values.

```
S|7|SOG,5.8 kn;HDG,212°;AWA,38° S
```

- One to three values, separated by `;`, each `label,text`. The first is the large one.
- `text` is finished, with its unit, and is drawn as it is. A plain angle has its `°`, an angle with side has no `@`
  part, and `—` has no unit.
- **Match `configId`**, as for Values. A Config that changes something drops the values held; new ones follow it.
- The sender sends it right after the Config, and then every 10 s in place of that second's Values. A phone that has
  lost the server doesn't send it.
- The watch app keeps the latest and saves it when it closes, with the time it arrived. The glance shows that, and how
  old it is.
- It came after version 3 without a new version: a watch app that doesn't know it ignores it.

### Staleness

- If the watch stops getting Values (out of range, or the phone's Garmin Connect closed), it shows that the
  values are no longer current rather than freezing the last ones. The watch app does so after 12 s.

A sender never queues: if a send hasn't finished, that second is skipped. The watch app may see gaps of a
second or two; it should always draw the latest Values it has.

### Test vectors

- The Config and Values strings above come from the example settings below. The plugin's and the watch app's
  tests use them.
- `fixtures/watch-format-v1.json`: how each Signal K value becomes the text the watch receives.
- `fixtures/watch-course-v1.json`: course input, and the entries expected from it.
- `fixtures/watch-anchor-v1.json`: what an anchor alarm publishes, and the entries expected from it.
- `fixtures/watch-history-v1.json`: History API answers and values seen, and the History message expected from them.
- `fixtures/watch-glance-v1.json`: values with their units, and the text and the Glance message expected from them.
- `fixtures/watch-ais-v1.json`: the boat, the other vessels and the `ais` settings, and the AIS entry expected from them.

The phone app keeps a copy of each file.

## The settings behind the messages

The pages are set up in the plugin's web app, or in the phone app, and stored as one JSON document per
Signal K server. The watch app never sees this document; it gets the Config and Values built from it.

```json
{
  "schemaVersion": 2,
  "configId": 7,
  "maxAgeSeconds": { "default": 10, "electrical": 120, "tanks": 120 },
  "pages": [
    { "id": "wind", "name": "Wind", "layout": "dial", "slots": [
      { "path": "environment.wind.speedApparent", "label": "AWS", "unit": "kn", "decimals": 1, "format": "number" },
      { "path": "environment.wind.angleApparent", "label": "AWA", "unit": "", "decimals": 0, "format": "angleSide" },
      { "path": "environment.wind.speedTrue", "label": "TWS", "unit": "kn", "decimals": 1, "format": "number" },
      { "path": "environment.wind.angleTrueWater", "label": "TWA", "unit": "", "decimals": 0, "format": "angleSide" } ] },
    { "id": "speed-depth", "name": "Speed and depth", "layout": "two", "slots": [
      { "path": "navigation.speedOverGround", "label": "SOG", "unit": "kn", "decimals": 1, "format": "number" },
      { "path": "environment.depth.belowTransducer", "label": "DEPTH", "unit": "m", "decimals": 1, "format": "number" } ] },
    { "id": "battery", "name": "Battery", "layout": "three", "slots": [
      { "path": "electrical.batteries.house.capacity.stateOfCharge", "label": "BATTERY", "unit": "%", "decimals": 0, "format": "number" },
      { "path": "electrical.batteries.house.voltage", "label": "VOLTAGE", "unit": "V", "decimals": 1, "format": "number" },
      { "path": "electrical.batteries.house.current", "label": "AMPS", "unit": "A", "decimals": 1, "format": "number" } ] }
  ]
}
```

- `configId` goes up by 1 on every save, wherever the document is stored. It is what ties Values to Config.
- `layout` is `one`, `two`, `three`, `dial`, `course` or `anchor`, with 1, 2, 3 or 4 slots, and none for the last two. On a dial the second and fourth slots
  are wind angles (`angleSide`). Its second and third slots can have `"showNumber": true`, which draws the value as a
  small number too. Left out, the apparent wind speed is the only number; the markers are there either way.
- `glance`, after `pages`, holds one to three slots of the same shape for the watch's glance, the large one first. They
  needn't be on any page. Without it, the watch app chooses. An editor that doesn't show it must keep it.
- `ais`, last, says which AIS targets go on the compass ring: `{ "show": "nearby", "nearbyMeters": 1852 }`. `show` is
  `nearby` (targets within `nearbyMeters`, and those the CPA plugin warns about), `warnings` (only the latter) or
  `off`. `nearbyMeters` is a whole number from 1 to 18520. Without `ais`, the values above apply, and both editors leave
  it out when they do. The limits for a warning are the CPA plugin's own.
- `schemaVersion` 2 came with protocol version 2; protocol 3 added the `course` layout to it without a new
  schema version, and later the `anchor` layout too. The plugin converts an older document when it starts, and keeps the
  original as `watch-settings.backup-<time>.json`. A document it can't read is left alone, and copied the same way before
  the next save.
- A sender that reads the document from the server leaves out a page it doesn't know and sends the others. Phone app 1.30
  and older send none of them.
- Page `name` is shown only where the pages are edited; the watch gets labels and units only.
- A slot's `unit` is `auto`, one of the units in `src/format/units.ts`, or empty. `auto` follows the server's unit
  preferences (Signal K server 2.34 or later), as the admin set them. On an older server it means knots, metres,
  °C, hPa, and nautical miles for distances. The sender replaces `auto` before it reaches the watch.
- `GET /signalk/v1/api/garmin-watch/units` says what `auto` means for each path on this server.
- `maxAgeSeconds` decides when a value becomes an em dash: `electrical.` and `tanks.` paths after 120 s,
  everything else after 10 s. The sender applies it. Two cases last longer whatever the document says: `environment.`
  paths other than wind, depth and current (temperatures, pressure, humidity) count for at least 120 s, as many of those
  sensors report once a minute, and a path whose `meta.timeout` on the server is longer counts for that long. The plugin
  does this; the phone app doesn't yet.
