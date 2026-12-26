# Changelog

All notable changes to this plugin. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## Unreleased

- On watches with an always-on display, the dimmed pages are easier to read: white instead of dark grey, and bold where there
  is one large value.
- The dimmed wind dial shows where the apparent wind comes from, with an orange arrow.

## 0.1.1 (2026-12-26)

- New logo: two low skerries on the horizon.
- The web app has new colours, navy and gold.
- On the watch, the app is now called just Skerry.
- While the watch looks for your boat, a slow swell moves under the text.

The plugin and the watch app work together with version 0.1.0 of each other, so you can update them in any order.

## 0.1.0 (2026-12-24)

First version.

### Watch

- Sends boat data to a Garmin watch over Bluetooth LE through BlueZ, sharing the adapter
  with other Bluetooth plugins. Once a second, or twice with **Send values twice a second**.
- Up to four watches at once with the same pages, on Bluetooth adapters that allow it.
- Up to eight pages: one, two or three values, a wind dial with apparent and true wind,
  the active course with its route, or the boat at anchor.
- The watch app draws every page with large bold values, letters its wind markers A and T, and shows the route on
  the whole screen. On the wind dial, night mode keeps a muted green to starboard.
- The wind dial shows one number, the apparent wind speed. The apparent wind angle and the true wind speed can be added
  under it in the web app, with **Show number**. With one number, a faint outline of the boat stands behind it.
- The watch app has a demo with made-up values, for trying it without a boat. Choose it in the menu while the watch looks for
  your boat. Every page says **DEMO**, and it stops when the boat is found.
- The course page shows the next turn as a line with the boat on it, and the minutes left. In the last two minutes the
  turn gets its colour and the new course shows. If you sail away from the next point for two minutes, an arrow points
  back to it.
- The anchor page shows the boat around its anchor with its trail, the distance to the anchor and the alarm radius. It
  turns orange close to the edge and red outside, and says when no alarm is set, the position is missing or the alarm
  has stopped. It reads signalk-anchoralarm-plugin or hoekens-anchor-alarm, and isn't an alarm of its own: the watch
  buzzes when the boat goes outside, but only while the app is open and connected. The
  page can be added only when one of them is turned on. The trail needs a plugin that records the boat's track, such as
  @signalk/tracks-plugin.
- Record a sail as a Garmin activity, from the watch's menu: the watch's own GPS track and heart rate, and the boat's
  speed through water, true and apparent wind speed and depth, whichever the boat has. The recording goes on when the
  boat is out of reach, and is saved when the app closes. When you save it, the watch shows its track with the
  distance and the time, and after a swipe the average and highest wind, the average speed over ground and the least depth.
- Units follow the server's unit preferences (Signal K server 2.34 or later), and any value can have a unit of
  its own instead. Older servers get knots, metres, °C and nautical miles.
- Tap a value for a graph of its last 1, 6 or 24 hours, from the server's History API or from what the plugin has
  seen since it started. Angles have no graph.
- The boat's heading for the watch app's compass ring, from a magnetic or a true heading. With the watch's own compass,
  the heading and the AIS targets are corrected for the magnetic variation.
- A value that is too old becomes a dash: after 10 seconds, or 2 minutes for batteries, tanks, temperatures, pressure and
  humidity. A longer `timeout` in the path's metadata counts instead.
- A value in a warning or an alarm zone is marked, by the zones set in the path's metadata on the server: the number turns
  orange or red, and its label gets a frame or a filled plate, which also shows in night mode. The watch doesn't buzz.
- Up to five AIS targets for that ring: nearby vessels, and those a CPA plugin such as signalk-ais-target-prioritizer
  warns about.
- The active polar's target angle on the wind dial, beating or running: a white line on each tack, and the true wind
  marker turns green on target. Needs true wind and a polar plugin that publishes `performance.targetAngle`, such as
  Polar Performance.
- Up to three values of your choice in the watch's glance, on watches that have one (all but the vívoactive 4S).
- Default pages built from what the server has, until you save your own.
- For 56 round Garmin watches: vívoactive, Venu, Forerunner, fēnix, quatix, epix, Enduro and MARQ. Used on a real
  vívoactive 4S and 6; the others are only tried in Garmin's simulator.
- Watches without a touch screen: the upper button goes through the graphs of a page's values.
- The watch app needs Connect IQ 3.2, which all the watches above have.
- Uses watch protocol version 3. The plugin and the watch app can be updated apart, but some new features need both.
- Saved pages are kept when an update changes how they are stored. A settings file the plugin can't read is copied to a
  backup before new pages are saved.

### Web app

- **AIS targets**, for choosing which vessels show on the compass ring, and how close is nearby.
- **Connection**, showing the connected watches with their model, app version and the last 10 minutes of the
  connection, or when a watch was last seen.
- **Pages**, for setting up the pages and the glance in a browser, with live values.
- The plugin's icon in the header, and in Signal K's list of web apps.

### API

- Read and save the pages, see which watches are connected and what the automatic units are, with an OpenAPI
  description in the server's documentation.
