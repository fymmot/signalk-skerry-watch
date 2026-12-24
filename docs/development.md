# Development

How the plugin is built, and why it works the way it does. For using it, see the [README](../README.md).

## Build and test

```sh
npm install
npm test            # vitest; the Bluetooth tests are skipped without Linux and dbus-daemon (Debian/Ubuntu: apt install dbus)
npm run typecheck
npm run build       # the plugin to dist/, the web app to public/
npm run web:dev     # the web app against a stand-in server with a made-up boat: http://127.0.0.1:3333/
```

The web app's code is in `web/`. `tools/build-web.mjs` bundles it with esbuild into `public/app.js`, and writes
`public/index.html` with a fingerprint in each file's address, so browsers fetch the new files after an update.
Neither is committed: `npm run build` makes them, and `npm install` from git runs the build. It imports the plugin's own model, formatter, defaults
and checks from `src/`, so the preview shows what the watch gets and a page that passes in the browser passes
in the plugin. `tools/web-dev.mjs` serves it with the real settings store and PUT handler, a boat whose values
move, and the stream; saving there takes any user name and the password `demo`.

`test/fakeBluez.ts` starts a private `dbus-daemon` and a stand-in for `bluetoothd`, so the D-Bus side
(interfaces, signatures, registration, notifications) is tested without Bluetooth hardware.

Note: `@jellybrick/dbus-next` 0.11.4 can't export D-Bus objects as shipped (its `Interface` constructor
hides the members `configureMembers` declares). `src/ble/bluez.ts` works around it in `ExportedInterface`.

## Watch app

The watch app is in [`watch-app/`](../watch-app/README.md), and isn't part of the npm package. What it and the
plugin say to each other is in [watch-protocol.md](watch-protocol.md). `tools/watch-tests.py` runs its unit tests.

## Animated demo

`docs/demo.gif` and `docs/demo.mp4` show the watch app's screens one at a time, a few seconds each. After a change to how
the watch app looks, make them again (macOS, with the Connect IQ SDK, `rsvg-convert` and `ffmpeg`):

```sh
pip install pillow fonttools
python3 tools/demo/record.py --key /path/to/developer_key
```

Any developer key will do, as the demo never leaves the simulator.

The screens, their order and captions, and the made-up trip behind the values are in `tools/demo/trip.py`. The app
draws the screens itself in the simulator, and the frames are drawn again from its drawing calls. The menu is the exception:
the system draws it, so `record.py` draws a copy from the simulator's own layout. If you change the menu in
`PageDelegate.mc`, change `menu()` there too. Add `--play` to only play the demo in the simulator, on repeat.

The pictures of the screens in the README, `docs/screens/`, are cut from the video at the same time. `--stills` makes
only them, and needs nothing but `ffmpeg`.

The first picture in the Signal K App Store, `assets/screenshots/watch.png`, is put together from them:
`bash tools/store-picture.sh`. The other two, `docs/editor.png` and `docs/connection.png`, are
the web app in a light theme, 1320 px wide at a scale of 1.33, with the made-up boat in `tools/web-dev.mjs`.

The texts and pictures for the Connect IQ Store are in `watch-app/store/`, see [listing.md](../watch-app/store/listing.md).
`python3 tools/connectiq-pictures.py` makes the pictures again from the video.

The App Store also shows the README, but only as plain Markdown. HTML tags show up as text, links to other files or headings
don't work, and a picture must be in the npm package (`files` in `package.json`).

## Releases

The plugin and the watch app share one version number, but people update them apart, so a release must work with older ones.
See [Compatibility](watch-protocol.md#compatibility).

1. Set the version in `package.json`, `CHANGELOG.md` and `APP_VERSION` in `watch-app/source/Protocol.mc` (a test checks
   that they agree), and commit.
   In the changelog, replace *unreleased* with the date.
2. Push, and wait for the CI to pass on that commit.
3. Publish to npm from that commit.
4. Tag the commit and push the tag:

   ```sh
   git tag v0.1.0
   git push origin v0.1.0
   ```

   The **Watch app release** workflow (`.github/workflows/watch-release.yml`) then builds and signs the watch app for
   each watch in `watch-app/manifest.xml`, and creates the GitHub release with the files and the version's section
   of the changelog. It stops if the tag, the versions and the changelog don't agree.
5. For the Connect IQ Store, download `connect-iq-store` from the workflow run's page and upload the `skerry-watch.iq` in
   it on [Garmin's site](https://apps.garmin.com/developer/upload). It holds the app for every watch in the manifest.

To only build, without a release, start the workflow by hand on GitHub: **Actions → Watch app release → Run workflow**.
The files are then on the run's page. On your own computer, with the Connect IQ SDK, this puts them in `release/`:

```sh
bash tools/build-watch.sh /path/to/developer_key
```

The workflow signs with the repository secret `CONNECTIQ_DEVELOPER_KEY`, the signing key in base64. To set it:

```sh
base64 -i /path/to/developer_key | gh secret set CONNECTIQ_DEVELOPER_KEY
```

`tools/install-connectiq.sh` installs the SDK in the workflow, and says where the device files come from and how to
update them. A new watch in the manifest needs device files that have it. To add one, see
[Watches](../watch-app/README.md#watches).

**Keep the signing key safe, and out of the repository.** An update in the Connect IQ Store must be signed with the
same key as the app it replaces.

## Design decisions

- **BlueZ over D-Bus, not `bleno`.** `bleno` takes over the adapter and in practice needs `bluetoothd` stopped,
  which would cut off the sensor plugins. BlueZ shares the adapter.
- **The settings are under the Signal K API.** Plugin routes under `/plugins/<id>` are admin-only. A GET route
  under `/signalk/v1/api` needs read access. The server answers every PUT there itself, so saving goes through
  `registerPutHandler`, which needs write access.
- **Messages are split into 20-byte pieces.** Connect IQ can't write more than 20 bytes at a time, has no call for
  a larger MTU, and Garmin's forum reports that values arriving at the watch are cut at 20 bytes.
- **Nothing is queued.** If the last message hasn't gone out when the next is due, that one is skipped, so the watch
  gets the latest values rather than a backlog.
- **Several watches, one stream.** BlueZ passes each notification to every watch that listens, and they all show the
  same pages, so a message is sent once for all of them. A new watch's hello sends the Config to everyone; a watch
  that already has it stays on its page. At most four (`MAX_WATCHES`), as each takes radio time.
- **Each watch has its own session,** which ends on a bye, a disconnect, or 30 s without a word. A watch sends a
  heartbeat every 10 s.
- **Advertising is renewed** when a watch joins or leaves, as the adapter stops it on a connection. The Raspberry Pi
  4's own adapter can't advertise connectably while a watch is connected, so that fails there until the watch has
  gone, and one watch is the limit.
- **No pairing.** Bonding came in Connect IQ 5.1.0 and the vívoactive 4S has 3.3. Instead, the plugin accepts only
  hello, heartbeat, bye and a request for history, none of which change anything.
- **The history graph has two sources.** The server's History API, when a storage plugin provides it, and the last 24
  hours of the values on the pages, which the plugin keeps in memory by the minute (`src/history.ts`). They are
  merged, so a server without storage still gets a graph, and the newest minutes are there before the storage has
  written them. The memory starts empty when the plugin starts. Storage that takes over 8 s is left out.
- **A recording has a fixed set of boat values.** Garmin Connect only shows values whose name and unit are built into the
  watch app, so they can't be chosen in the web app. The plugin follows their paths all the time, so they are there at once,
  but sends them only while a watch records (`src/format/recorded.ts`).
- **The age of a value** counts from when the plugin received it, as the source's clock may be wrong. Values the
  server replays when the plugin subscribes are aged by their own timestamp.
- **The plugin id must stay `signalk-garmin-watch`.** Clients look for it in the server's feature list, and
  the server saves the settings under it. The npm package is called `signalk-skerry-watch`.

## Settings API

The Signal K server lists these under **Documentation → OpenAPI** too (`src/openapi.ts`).

| | |
| --- | --- |
| Read | `GET /signalk/v1/api/garmin-watch/settings`, read access. 200 with the document, 204 before the first save, 404 when the plugin is off or not installed |
| Save | `PUT /signalk/v1/api/vessels/self/garminWatch/settings`, write access, body `{"value": document}`. The reply's `statusCode`: 200 with the saved document in `put`, 400 with the reason in `message`, 409 when someone saved in between. 405 when the plugin is off or not installed |
| Watch | `GET /signalk/v1/api/garmin-watch/status`, read access: a `WatchStatus` (`src/api.ts`): the watches connected over Bluetooth with their app version and connection quality, and the last one seen, for the web app's Connection page. The quality goes by how punctual the watch's heartbeats are and by lost connections, as BlueZ doesn't give a connection's signal strength over D-Bus. `model` is the one connected longest. A watch fed by the phone doesn't show here. 404 when the plugin is off |

On a save the plugin sets `configId` to the sent `configId` plus 1. The document format is in
`src/settings/model.ts` and its rules in `src/settings/validate.ts`. The phone app has a copy of both, so change neither
without the other. `fixtures/watch-format-v1.json` holds the formatting examples both must match.

## Bluetooth protocol

| | UUID | |
| --- | --- | --- |
| Service | `7fd80001-957a-4db0-a5ef-7d116f7d6ad0` | Advertised |
| `toWatch` | `7fd80002-957a-4db0-a5ef-7d116f7d6ad0` | Notify: Config, Route, Values and History |
| `fromWatch` | `7fd80003-957a-4db0-a5ef-7d116f7d6ad0` | Write: hello, heartbeat, history request, bye |
| `boatName` | `7fd80004-957a-4db0-a5ef-7d116f7d6ad0` | Read: the advertised name, UTF-8, at most 20 bytes |

The watch reads `boatName` after connecting, to check it has the right boat: Connect IQ doesn't always show
a scan result's name, and BlueZ sends the name in the scan response. Reading it starts no session.

Messages are the watch protocol version 3 (`src/format/protocol.ts`), split into pieces of at most 20 bytes:
one header byte (bit 7 first piece, bit 6 last piece, bits 0–5 message number), then up to 19 bytes of the
message's UTF-8 (`src/ble/framing.ts`).

## Testing on board

### 0. The Pi

```sh
bash tools/pi-check.sh            # or: bash tools/pi-check.sh hci1 pi
```

Checks, without changing anything: BlueZ running and its version, the adapter powered, a free advertising
slot, GATT serving, and Signal K's user in the `bluetooth` group. Fix anything marked FAIL first.

### 1. The plugin, without the watch

From a laptop near the boat, or from the Pi with a USB dongle as a second adapter:

```sh
pip install bleak
python3 tools/fake-watch.py                  # or --name "Boat name", --adapter hci1
```

It finds the boat, reads its name from the `boatName` characteristic (and says whether the scan showed the
name), says hello, and prints the Config and each Values message with the time since the last one. Ctrl-C sends a bye and prints the median and longest gap between Values. The plugin's status line should
read "Watch connected: fake-watch".

### 2. The sensor plugins keep their readings

Count Victron and Ruuvi updates for 5 minutes without a watch, then 5 minutes with one connected:

```sh
node tools/count-updates.mjs --token READ_ONLY_TOKEN --minutes 5 'electrical.*' 'environment.*'
```

### 3. With the watch

- **Delay:** change a value you can see (put the boat's speed log in a bucket, or blow on the wind sensor)
  and film the instrument and the watch together; count frames.
- **Range:** walk away through the cabin until the watch shows "No data", note where.
- **Battery:** note the watch's battery before and after an hour on the boat page.

### If the watch doesn't find the boat

- Is the plugin's status line "Waiting for the watch: advertising as …"? While another watch (or
  `fake-watch.py`) is connected, some adapters can't be found by a second one.
- Does `fake-watch.py` find it from a phone-sized distance? If it does and the watch doesn't, the watch's
  scan is the problem: Garmin's forum reports Connect IQ missing some advertisers, with a hint that it may
  ignore ones flagged as dual-mode (Bluetooth Classic and LE), as the Pi's adapter is. The free
  Connect IQ app "BleScan" shows what the watch sees.
- A "Boat" setting that doesn't match: clear it in the Garmin Connect app, and the watch takes the first boat
  it finds.
