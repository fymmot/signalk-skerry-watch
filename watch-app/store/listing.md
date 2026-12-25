# Connect IQ Store listing

What to fill in on [Garmin's upload form](https://apps.garmin.com/developer/upload). The pictures are in this folder, and
`python3 tools/connectiq-pictures.py` makes them again. The description is plain text, as the store doesn't show Markdown.

## Title

At most 50 characters.

```text
Skerry Watch for Signal K
```

## Description

At most 4000 characters. The store shows about the first 400 and hides the rest behind "More", so what the app needs
must come before that.

```text
Your boat's data on your wrist.

Skerry Watch shows wind, speed, depth, battery, tanks and more on your Garmin watch. It connects straight to the boat over Bluetooth, so it works without a phone or internet.

You need a Signal K server on your boat, with the free Skerry Watch plugin. Without them the app has no data to show, but you can still try the demo.

PAGES YOU CHOOSE

Set up the pages you want and swipe between them on the watch.

• Values: one, two or three numbers on a page, from anything your Signal K server has.
• Graph: tap a value to see its last 1, 6 or 24 hours.
• Wind dial: apparent and true wind around your boat.
• Course: the next turn on your route, with the time and distance to it.
• Anchor: your boat and its distance to the anchor. For viewing only, and needs an anchor alarm plugin in Signal K. The watch buzzes if the boat leaves the alarm circle, but only while the app is open and connected.

You can also turn on a compass ring that shows nearby AIS targets, and a night mode in dim red.

RECORD YOUR SAIL

Save your sail as a Garmin activity, with the track and heart rate from your watch and the speed through water, wind and depth from your boat. Touch and hold the screen and choose Record sail.

TRY IT WITHOUT A BOAT

The demo shows the app with made-up values. While the app looks for your boat, touch and hold the screen and choose Demo. On watches without a touch screen, hold the up button.

WHAT YOU NEED

• Signal K server version 2, with Node.js 22 or later
• Linux and Bluetooth on the server, for example a Raspberry Pi 4
• The Skerry Watch plugin, from Signal K's own App Store

New to Signal K? It's free software that collects the data from your boat's instruments, often on a small computer like a Raspberry Pi.

GET STARTED

1. In Signal K, install Skerry Watch from the App Store, restart the server and enable the plugin.
2. Open Skerry Watch on your watch while you're close to the server. It finds your boat and shows a few pages to start with.
3. To change the pages, open Webapps in Signal K and choose Skerry Watch, on a phone, tablet or computer.

GOOD TO KNOW

• The app has been used on a real vívoactive 4S and vívoactive 6. The other watches have only been tried in Garmin's simulator, so please open an issue on GitHub if something doesn't work on yours.
• The watch only reads data, so nothing you do on it can change anything on your boat.
• The Bluetooth connection isn't encrypted, so anyone nearby with the app can see the values on your pages.
• The app doesn't collect any data about you. A sail you record is saved on your watch like any other activity, and syncs to Garmin Connect if you use that.
• Recording uses the watch's GPS and heart rate sensor, so the battery runs down faster.

NOT FOR NAVIGATION

Use the watch as a handy extra display, not as your only source of information. The values can be wrong, late or missing. The app is not an anchor alarm, so keep your usual one on.

HELP

Guide, questions and source code: https://github.com/fymmot/signalk-skerry-watch

Skerry Watch isn't made by or connected to Garmin.
```

## What's new

```text
First version.
```

## Pictures

| Field | File | Garmin's limit |
| --- | --- | --- |
| Cover image | `cover.png` | 500 × 500, 300 KB. The store crops it to a circle |
| Hero image | `hero.jpg` | 1440 × 720, 2 MB |
| Icon on the watch's own store | `icon-128.png` | 128 × 128 |
| Screen images, in this order | `screen-1.jpg` to `screen-5.jpg` | Five, 150 KB each |

## The other fields

| Field | Answer |
| --- | --- |
| App file | `skerry-watch.iq` from the release (see [Releases](../../docs/development.md#releases)) |
| Version | The same as in `package.json` |
| Price | Free |
| Extra hardware needed | Yes: a Signal K server with Bluetooth. Link to `https://github.com/fymmot/signalk-skerry-watch#what-you-need` |
| Companion phone app | None |
| Collects personal data | No |
| ANT+ | No |
| Permissions, if the form asks why | Bluetooth: the data from the boat. Positioning and Sensor: the track, heart rate and compass. FIT recording and FIT contributions: saving a sail with the boat's values |
| Source code | `https://github.com/fymmot/signalk-skerry-watch` |
| Move to new watches automatically | No, as each new watch should be tried in the simulator first |
| Contact email | An address you don't mind being public |

The sizes in px are from [Garmin's guidelines](https://developer.garmin.com/brand-guidelines/connect-iq/). The other limits
and most of the fields come from developers on Garmin's forum, not from Garmin's own documentation. Check them against the
form.
