# Skerry Watch for Signal K

**Your boat's Signal K data on your Garmin smartwatch**

![The watch app: finding the boat, a wind dial, speed and depth, a graph of the depth, the battery, a low battery in orange and then red, the next turn, the route map, the menu with Record sail, a sail being recorded and its summary, the boat at anchor, a compass ring that turns, night mode, and pages with one, two and three values.](docs/demo.gif)

Skerry Watch shows your speed, depth, wind, course and more on your wrist. The watch connects straight to your Signal K
server over Bluetooth, so it works without a phone or internet.

There are two parts:

- **The Signal K plugin** runs on your boat's server and sends the data over BLE. It includes a web app where you choose
  what the watch shows.
- **The watch app** runs on the watch and shows your pages.

## What it shows

You set up several pages of data and swipe between them on the watch. The values can be any numbers your Signal K server
has, in your preferred units. There are six layouts to choose from.

| Wind dial | Course | Anchor |
| --- | --- | --- |
| ![A dial with a faint outline of the boat, an orange marker A and a blue marker T to starboard, and a white target line on each side. In the middle, apparent wind speed 15.7 kn.](docs/screens/wind-dial.png) | ![A line with the boat on it, and a red arrow at the end that turns to port. Beside it, the new course 058° and 0.2 nm.](docs/screens/course.png) | ![A ring marked 35 m with an anchor in the middle. The boat lies to the south, 23 m from the anchor, with its trail behind it.](docs/screens/anchor.png) |

- **Wind dial:** The bow of the boat is at the top. The orange marker (A) shows the apparent wind angle and the blue one
  (T) the true wind angle. The large number is the apparent wind speed. With a polar plugin, white lines show your
  target angles, and T turns green on target.
- **Course:** The next turn on your route, and the time and distance to it. In the last two minutes the arrow turns red
  for port or green for starboard, and you see the new course instead of the time.
- **Anchor:** Your boat and its distance to the anchor. The ring is the alarm radius, and it turns orange when you're
  close to it and red when you're outside. For viewing only, and needs an anchor alarm plugin.

| 1 value | 2 values | 3 values |
| --- | --- | --- |
| ![Water temperature, 17.4 °C, in large digits.](docs/screens/one-value.png) | ![Speed over ground, 5.9 kn, above a depth of 12.3 m.](docs/screens/two-values.png) | ![Battery at 86 %, with 13.1 V and -4.7 A below it.](docs/screens/three-values.png) |

- **1 value:** One large number that is easy to read at a distance.
- **2 values:** Two numbers of the same size. The arrow shows that the depth is decreasing.
- **3 values:** One large number and two smaller ones that belong with it.

If you've set zones for a value in Signal K, such as a lowest depth, its number turns orange for a warning and red for an
alarm.

The watch can only read data, so nothing you do on it can change anything on your boat.

## Configuration

You set up the watch in the plugin's web app. Once the plugin is installed, you find it in the Signal K admin page under
**Webapps → Skerry Watch**, and it works on a phone, tablet or computer.

![The web app's Pages tab: the list of pages to the left, the chosen page's layout and values in the middle, and a preview of the watch to the right.](docs/editor.png)

- **Pages:** Add a page or select one, and choose a layout. Then choose a value for each place in the layout, and change
  its label, unit or number of decimals if you want to. On the wind dial, you can tick **Show number** to add the
  apparent wind angle or the true wind speed.
- **Glance:** What you see in the watch's list of glances, without opening the app. It shows the values from when you
  last closed the app. The vívoactive 4S doesn't have glances.
- **AIS targets:** Which vessels show as dots on the compass ring: those nearby and those with a collision warning, only
  the warnings, or none.

When you select **Save**, the watch updates within a few seconds. If your server has logins, you need an account that is
allowed to make changes.

The **Connection** tab shows which watch is connected, and how good the connection has been for the last 10 minutes. That
helps when you look for a good place for the server or its Bluetooth adapter.

![The web app's Connection tab: a vívoactive 4S is connected, with a good connection for the last 10 minutes.](docs/connection.png)

You turn the compass ring and night mode on and off on the watch itself. The Bluetooth adapter and a few other things are
in the plugin's own settings (see Settings below).

## What you need

- Signal K server version 2, with Node.js 22 or later
- Linux and Bluetooth on the server, for example a Raspberry Pi 4
- One of the Garmin watches below
- A computer, to copy the app to the watch

## Watches

| Series | Models |
| --- | --- |
| vívoactive | 4S, 5, 6 |
| Venu | 2, 2 Plus, 2S, 3, 3S, 4 |
| Forerunner | 70, 165, 170, 255, 255s, 265, 265s, 570, 955, 965, 970, and their Music versions |
| fēnix | 7, 8, 9 and E, with their S, X, Pro and Solar versions |
| quatix | 7, 7X Solar, 7 Sapphire, 7 Pro, 8, 8 Pro |
| epix, Enduro, MARQ | epix (Gen 2) and Pro, Enduro 3 and 4, MARQ (Gen 2 and 3) |

Most of these haven't been tested on a real watch yet, so please
[open an issue](https://github.com/fymmot/signalk-skerry-watch/issues) if something doesn't work on yours.

## Get started

### 1. Install the plugin

1. In the Signal K admin page, open the App Store, search for **Skerry Watch** and install it.
2. Restart the server when Signal K asks you to.
3. Go to **Server → Plugin Config** and enable **Skerry Watch**.

On the admin page's **Dashboard**, the plugin's status should now say that it's waiting for the watch. If it doesn't, see
Troubleshooting below.

### 2. Install the watch app

The watch app isn't in Garmin's Connect IQ Store, so you copy it to the watch from a computer:

1. Download the file for your watch from the
   [releases page](https://github.com/fymmot/signalk-skerry-watch/releases), for example
   `skerry-watch-vivoactive4s.prg`.
2. Connect the watch to the computer with its USB cable. On a Mac, you also need a program that can open MTP devices,
   such as OpenMTP.
3. Copy the file to the `GARMIN/APPS` folder on the watch.
4. Disconnect the watch.

A quatix uses the same file as the watch it's built on:

| quatix | File |
| --- | --- |
| 7 | `skerry-watch-fenix7.prg` |
| 7X Solar | `skerry-watch-fenix7x.prg` |
| 7 Sapphire | `skerry-watch-epix2.prg` |
| 7 Pro | `skerry-watch-epix2pro47mm.prg` |
| 8 | `skerry-watch-fenix847mm.prg` |
| 8 Pro | `skerry-watch-fenix8pro47mm.prg` |

### 3. Connect

Open **Skerry Watch** on the watch while you're close to the server. It finds your boat and shows a few pages to start
with, based on the data your server has. Change them in the web app whenever you like.

The plugin and the watch app don't have to be the same version. Update them when you can, as some new features need both.

## Use the watch

Swipe up or down to change page. You can also open graphs and the route map, record your sail, and turn on a
compass ring and night mode:

| Graph | Route map | Compass ring | Night mode | Recorded sail |
| --- | --- | --- | --- | --- |
| ![A graph of the depth over 6 hours, with the lowest at 4.3 m and the highest at 15.0 m.](docs/screens/graph.png) | ![A route on a map with the boat before Kalvholmen, the next point, and Sandhamn as the destination. Arrival at 15:13 and 5.1 nm left.](docs/screens/route-map.png) | ![Heading 131° inside a compass ring that is turned so that north is to the left. An arrow on the ring marks the heading, and a red, an orange and two hollow dots mark other vessels.](docs/screens/compass-ring.png) | ![The wind dial in dim red and green on black.](docs/screens/night-mode.png) | ![The track of a recorded sail, from a white ring to an orange dot. Below it, 8.4 nm in 1 h 27 min, and Saved.](docs/screens/sail-track.png) |

- **Graph:** Tap a value, then swipe to change between 1, 6 and 24 hours. The wind dial and angles don't have graphs.
- **Route map:** Tap the course page to see the whole route, when you arrive and how far is left.
- **Compass ring:** A ring that shows your heading, on the pages with values. Choose **Watch compass** if you want it to
  turn with you. Other vessels then show as dots in the direction where you find them: hollow for nearby, and orange or
  red for a collision warning.
- **Night mode:** Everything in dim red, to protect your night vision.
- **Record sail:** Records your sail as a Garmin activity, with your track and heart rate from the watch and the speed
  through water, wind and depth from the boat. Then you see its track, distance and time, and
  the wind and depth when you swipe.

Touch and hold the screen to start or stop a recording, or to turn the compass ring or night mode on and off.

If your watch has no touch screen, change page with the up and down buttons. Press the upper right button instead of
tapping, and hold the up button instead of holding the screen.

A dash (`—`) means that the value is missing or too old.

**No boat nearby?** Try the demo: while the watch looks for your boat, touch and hold the screen and choose **Demo**. The
values are made up, and every page says **DEMO**. Go back to stop it.

The course page follows the destination or route that is active in Signal K, for example one you set in your
chartplotter app.

### Features that need another plugin

Some features get their data from other Signal K plugins:

| Feature | What you need |
| --- | --- |
| Course page and route map | **Course Data provider**, which comes with Signal K |
| Anchor page | An anchor alarm plugin (see Anchor page below) |
| Target lines on the wind dial | A polar plugin, such as **Polar Performance**, and true wind data |
| Collision warnings for AIS targets | A CPA plugin, such as **signalk-ais-target-prioritizer** |
| Graphs from before the server's last restart | A plugin that stores history and supports the History API |

## Anchor page

The anchor page is only for viewing right now. You can't drop the anchor or set the alarm from the watch, so you do that
in one of these plugins. Turn one on before you add the page, but not both, as they disturb each other:

- **Anchor Alarm** (`signalk-anchoralarm-plugin`)
- **Hoeken's Anchor Alarm** (`hoekens-anchor-alarm`)

The watch buzzes if the boat goes outside the alarm radius, but only while the watch app is open and connected, so keep
the plugin's own alarm on.

To see the boat's trail too, install **@signalk/tracks-plugin**, which needs Signal K server 2.33 or later.

## Range

How far the watch reaches varies from boat to boat, so walk around with it and see where it works. If you go out of
range, the watch reconnects when you come back.

Metal and cables around the server weaken the signal, so it can help to move the server out in the open. You can also
use a USB Bluetooth adapter on an extension cable and put it somewhere better.

Steel, aluminium and carbon fibre boats block Bluetooth more than fibreglass and wooden ones. Your body blocks it too,
so it can help to wear the watch on the other wrist.

## Battery life

You can keep the app open for a long time. On a vívoactive 6, the battery level was the same after an hour with the app
open and connected. Other watches may use more.

If your watch has an always-on display, the app switches to a simple, dimmed version of the page after a few seconds, to
save battery. Raise your wrist or tap the screen to see the full page again.

The **Watch compass** setting uses more battery, as it keeps the watch's compass running while the full page is showing.
So does recording, as it keeps the watch's GPS and heart rate sensor on.
Close the app when you don't need it.

## More than one watch

Up to four watches can connect at once and show the same pages, if your Bluetooth adapter allows it. The Raspberry Pi
4's built-in Bluetooth only handles one watch at a time, but some USB adapters can handle more. To check yours, run this
on the server, with your adapter's name instead of `hci1`:

```sh
sudo hciconfig hci1 lestates | grep "Connectable Advertising State and Peripheral Role"
```

If the line starts with `YES`, the adapter can handle more than one watch.

## Settings

You find these under **Server → Plugin Config → Skerry Watch**.

| Setting | Default | What it does |
| --- | --- | --- |
| Send data to the watch over Bluetooth | On | Turn this off to stop sending data. Your pages are kept |
| Bluetooth adapter | `hci0` | `hci0` is usually the built-in one, and `hci1` a USB adapter |
| Name the watch looks for | Your boat's name | At most 20 letters, or fewer with letters like å, ä and ö |
| Send values twice a second | Off | Updates faster, but uses more of the watch's battery |
| Time zone for arrival times | The server's | Set this if arrival times are wrong, for example to `Europe/Stockholm` |

## Troubleshooting

Start by running the check script on the server. It looks for common problems and doesn't change anything:

```sh
bash ~/.signalk/node_modules/signalk-skerry-watch/tools/pi-check.sh
```

### The plugin shows an error

| Status | What to do |
| --- | --- |
| Could not connect to D-Bus | Check that D-Bus is running on the server, and that Signal K is allowed to use it |
| Could not register the watch service with BlueZ | Check that the Bluetooth adapter is on, and that Signal K is allowed to use Bluetooth (see below) |
| BlueZ (bluetoothd) is not running | Start Bluetooth with `sudo systemctl start bluetooth` |

To allow Signal K to use Bluetooth, add the user it runs as to the `bluetooth` group and restart Signal K:

```sh
sudo usermod -aG bluetooth <user>
sudo systemctl restart signalk
```

### The watch doesn't find the boat

- Move close to the server and open the app again.
- Close the app on any other watch that may be connected.
- In the Garmin Connect app on your phone, open the settings for Skerry Watch and clear **Boat**. The watch then connects
  to the first boat it finds.
- Make the server announce itself more often. Add this to `/etc/bluetooth/main.conf`, then restart the server:

  ```ini
  [LE]
  MinAdvertisementInterval=160
  MaxAdvertisementInterval=240
  ```

### The watch loses the connection

Try it right next to the server. If it works there, the watch was probably out of range. See the tips under Range above.

### A value is often just a dash

A value turns into a dash after 10 seconds without an update, or 2 minutes for batteries, tanks, temperatures, pressure
and humidity. If your sensor reports less often than that, set a longer `timeout` in the path's metadata in Signal K.

### Other Bluetooth sensors update less often

The plugin works alongside other Bluetooth plugins, but they share the same adapter. If your sensors slow down, add a
USB Bluetooth adapter and choose `hci1` in the settings.

## Privacy

The Bluetooth connection isn't encrypted, so anyone nearby with the watch app can see the values on your pages. They
can't change anything. If you don't want others to see your data, turn off Bluetooth in the plugin's settings when you
aren't using the watch.

## Development

- [Development guide](https://github.com/fymmot/signalk-skerry-watch/blob/main/docs/development.md): build, test and release
- [Watch app](https://github.com/fymmot/signalk-skerry-watch/blob/main/watch-app/README.md): the watch app's code
- [Watch protocol](https://github.com/fymmot/signalk-skerry-watch/blob/main/docs/watch-protocol.md): the messages between the plugin and the watch
- [Changelog](https://github.com/fymmot/signalk-skerry-watch/blob/main/CHANGELOG.md)

## Not for navigation

Use the watch as a handy extra display, not as your only source of information. The values can be wrong, late or
missing, so always navigate with your boat's own instruments, up-to-date charts and a good lookout. You use the plugin
and the watch app at your own risk.

## Licence

[MIT](https://github.com/fymmot/signalk-skerry-watch/blob/main/LICENSE). Some of the watch app's fonts are made from Roboto
Condensed, which is under the
[Apache License 2.0](https://github.com/fymmot/signalk-skerry-watch/blob/main/watch-app/fonts/LICENSE).
