# Focus tracker

Part of the dayanpi docs. Setting up and running the Pi is in the [manual](MANUAL.md).

The webcam sits at your desk, pointed down at your face, hands and desk. The site works out whether you're **focused**, **on your phone**, or **away**, keeps today's totals, and logs every change. It's being built one step at a time; steps 1 to 4 are in.

It runs two small models on the Pi itself (nothing goes to the cloud), and they're in `models/`. They run through OpenCV, which is already installed, so there's nothing new to `pip install`.

From across the desk a phone is only a few dozen pixels, which is too small for the model to spot reliably. So each check runs the model twice: once on the whole frame to find you, then again on a zoomed-in crop around you to find the phone. That roughly doubles the time per check, which is still fine at one check a second.

## Step 1: detector check

This shows what the camera can actually pick up at your desk. The site owns the camera, so stop it while the check runs:

```bash
cd ~/Desktop/site-page/dayanpi
git pull origin main
sudo systemctl stop dayanpi
.venv/bin/python -m dayanpi.focus.check
sudo systemctl start dayanpi
```

It walks you through four 20-second phases with a 5-second countdown before each:

1. **Working:** sit and work like normal.
2. **Mouse:** keep working with your hand on your mouse: move it, scroll, click.
3. **Phone:** pick up your phone and use it like you normally would.
4. **Away:** get up and walk out of view.

About once a second it prints a line like this:

```text
[mouse     7s] person 0.91      | phone 0.58>-    | mouse 0.71 | face turn +0.04 tilt 0.47   |  212 ms
```

- **person / phone / mouse:** how sure the model is (0 to 1). `-` means it saw nothing. `0.58>-` means the model saw a phone at 0.58, and the [mouse veto](#the-mouse-veto) threw it out because a mouse outscored it in the same spot.
- **turn:** how far your nose is left or right of center, in eye-widths. Around 0 means you're facing the camera.
- **tilt:** where your nose sits between your eyes (0) and your mouth (1). This changes when you look down.
- **ms:** how long one check took.

At the end it prints a summary table: for each phase, each check's best phone score as the median, the 90th percentile and the highest, before the mouse veto and after it (after is what the tracker gets). Under it is a suggested `PHONE_MIN`: the lowest 0.05 step above everything the working and mouse phases scored (never under 0.5), as long as at least 3 of 5 phone checks reach it, since that's what the tracker needs to say "on phone". If nothing fits it says "No PHONE_MIN separates them" instead of guessing. Send the summary to Claude to set `PHONE_MIN` from it. The check doesn't run the hand models, so its phone scores are the detector's, before the "in your hand" filter below.

Everything lands in `focus_check/`:

- `summary.txt`, plus one marked-up snapshot per phase (`working.jpg`, `mouse.jpg`, `phone.jpg`, `away.jpg`), with mice boxed in purple
- `frames/`: a clean, unmarked camera frame every 2 seconds (`working_00.jpg`, `phone_03.jpg`, ...). These are for re-testing the detector off the Pi. The drawn boxes on the snapshots confuse the model, so it needs the clean ones. Each run clears out the old frames.

Want longer phases? Use `--seconds 30`.

## Getting the files to your Mac

These are photos of you and your room, so keep them out of git (`focus_check/` is in `.gitignore`, so a normal `git add .` skips them). Copy them over SSH instead. On the Mac:

```bash
scp -r dayoon@dayoon.tail279594.ts.net:~/Desktop/site-page/dayanpi/focus_check ~/Desktop/
```

(Use whatever address you normally SSH to if that one doesn't work.) Then attach `summary.txt`, the snapshots and the `frames/` files in the chat with Claude.

If it says **No camera frames**, the service is still running. Run `sudo systemctl stop dayanpi` and try again.

## Where the models come from

- `models/face_detection_yunet_2023mar.onnx` is YuNet from OpenCV's model zoo (github.com/opencv/opencv_zoo, MIT license).
- `models/yolo26n_480x640.onnx` is Ultralytics' YOLO26 nano (AGPL-3.0), converted to ONNX at 640x480 (the webcam's size; the Pi camera's 768x432 gets padded to fit). The original weights are a PyTorch file, so the conversion happens on the Mac, not the Pi. To redo it (`-U` matters if you're reusing an old `/tmp/yolo-export`: older Ultralytics doesn't know `yolo26n`):

```bash
python3 -m venv /tmp/yolo-export
/tmp/yolo-export/bin/pip install -U ultralytics onnx onnxslim onnxruntime
cd /tmp
/tmp/yolo-export/bin/python -c "from ultralytics import YOLO; YOLO('yolo26n.pt').export(format='onnx', imgsz=(480, 640), opset=12, simplify=True)"
mv /tmp/yolo26n.onnx ~/Desktop/code/projects/site-page/models/yolo26n_480x640.onnx
```

`opset=12` keeps it loadable by OpenCV's DNN module, and `imgsz=(480, 640)` means the camera frame goes in as-is, with no padding.

Quick check before you push. This should print `(1, 84, 6300)`:

```bash
cd ~/Desktop/code/projects/site-page
/tmp/yolo-export/bin/python -c "import cv2, numpy as np; net = cv2.dnn.readNetFromONNX('models/yolo26n_480x640.onnx'); net.setInput(np.zeros((1, 3, 480, 640), np.float32)); print(net.forward().shape)"
```

That's 84 numbers (a box, then a score for each of the 80 COCO classes) for each of the 6300 spots the model checks. YOLO26 can also export "NMS-free" (`nms=False`, end-to-end), which gives `(1, 300, 6)` instead. The detector can't read that one, so stick with the plain export above.

The two hand models (for the [hand signs](#hand-signs)) come ready-made, no conversion:

- `models/palm_detection_mediapipe_2023feb.onnx` is the palm detector from OpenCV's model zoo (huggingface.co/opencv/palm_detection_mediapipe, Apache 2.0), converted from Google's MediaPipe Hands.
- `models/handpose_estimation_mediapipe_2023feb.onnx` is the hand pose model from the same zoo (huggingface.co/opencv/handpose_estimation_mediapipe, Apache 2.0), also from MediaPipe Hands.

Both give the same output on OpenCV 4.12 and 5.0. To check after swapping one, this should print `[(1, 2016, 18), (1, 2016, 1)]` and then `[(1, 63), (1, 1), (1, 1), (1, 63)]`:

```bash
cd ~/Desktop/code/projects/site-page
.venv/bin/python -c "
import cv2, numpy as np
for name, size in (('palm_detection_mediapipe_2023feb', 192), ('handpose_estimation_mediapipe_2023feb', 224)):
    net = cv2.dnn.readNetFromONNX(f'models/{name}.onnx')
    net.setInput(np.zeros((1, size, size, 3), np.float32))
    print([out.shape for out in net.forward(net.getUnconnectedOutLayersNames())])
"
```

The palm model gives 2016 possible palms (a box plus 7 points on the palm, then a score for each). The hand model gives 21 joints as x, y, depth, then how sure it is there's a hand, which hand it is, and the joints again in 3D. The app only uses the first two.

## Steps 2 to 4: the tracker runs inside the site

Once the models are in `models/`, the site runs the detector by itself, about once a second, on the same camera frames the video feed uses. There's nothing to start. If the model files are missing it just logs a warning and the desk page says "The detector isn't running on the Pi" in a gray line under the totals.

**The states**

| State | Means | Rule |
| --- | --- | --- |
| **focused** | At the desk, no phone in sight | You're seen in 2 checks in a row |
| **on phone** | Phone in hand | Phone spotted in your hand at 0.6 or more (`PHONE_MIN`) in 3 of the last 5 checks. Back to focused after 5 checks without it |
| **away** | Nobody at the desk | 10 seconds without you |
| **unknown** | Just started, or no camera frames for 30 s | |

The numbers come from the real frames (a quick glance at the phone doesn't count; walking out of frame for a second doesn't count either). They're constants at the top of `dayanpi/focus/tracker.py` if they need tuning.

**Only a phone in your hand counts.** A phone lying on the desk would otherwise count as "on phone" all day, so a phone only counts when its box touches one of your hands, or comes within a quarter of a hand's length of it. The hands come from the same models as the [hand signs](#hand-signs), and each camera checks its own phones against its own hands. If the hand models are missing (or crash), phones count anywhere in the picture, like before. On the camera peek, a phone only gets a box when it counts, so a phone on the desk with no box is working as intended. The margin is `NEAR_HAND_MARGIN` in `dayanpi/vision/hands.py`.

### The mouse veto

A hand on a mouse looks a lot like a hand on a phone, and it's right next to your hand by definition, so the rule above can't catch it. The model already sorts each box into its single best class (a box that's mostly "mouse" never counts as a phone), but it can still put a separate phone box on top of your mouse. So both passes look for mice too, and a phone doesn't count when a mouse box that scored at least as high sits on it: they overlap by more than 0.3 (intersection over union), or the phone's middle is inside the mouse's box. A weaker mouse, or a mouse somewhere else on the desk, leaves the phone alone. Each camera checks its own phones against its own mice, before the hand check, and the laptop camera in the site does exactly the same. It's `drop_mouse_phones` in `dayanpi/vision/detector.py` (`dropMousePhones` in `web/src/lib/vision/detector.ts`), and the overlap is `MOUSE_VETO_IOU`.

`PHONE_MIN` went from 0.5 to 0.6 alongside it, as a starting point. The real number comes from [the detector check](#step-1-detector-check)'s mouse phase: rerun it whenever the camera moves or you get a new mouse or phone, and send Claude the summary.

**What it counts for the day:** focus time, phone time, away time, pickups (every switch into "on phone"), and your best focus streak. The day rolls over at local midnight. A restart doesn't lose the day: the service rebuilds today's totals from the log when it starts (it can lose up to 30 s).

**The top of your desk page** (`/me`) has no card around it, just:

- **The state, in big letters:** Focused, On your phone, Away (or Waiting while it works it out). When it changes, the old word blurs out and the new one blurs in.
- **The timer** next to it, in the state's color (teal, orange, violet): how long you've been in this state, like `42:18`, or `1:05:09` past an hour. The digits roll as they change, and it starts over at `00:00` when the state does.
- **Today's timeline** from 6 am to midnight (teal = focused, orange = phone, light violet = away). It starts earlier if you were up before 6, or if you open it before 6. The piece you're in right now is in the state's color with a slow shine on it, and the black line is now.
- **One line of totals:** "3h 12m focused · 24m on your phone · 2 pickups". The numbers roll when they change.
- **The Mac line** at the right of the totals (see [the Mac helper](#steps-2-to-4-the-tracker-runs-inside-the-site) below): "On the Mac · Code", "On the Mac · youtube.com in Google Chrome", "Mac tracking paused" or "The Mac isn't reporting". You get a small **Pause** or **Resume** next to it; members just see the line.
- **A quiet gray line** under the totals only when something's wrong: the detector isn't running, the camera isn't sending frames (so time isn't counted), or the voice can't speak (and why).

Your best streak is still counted and still on each day's page, it's just not on the Desk any more.

**Callouts** are the things it says (out loud once the speaker's in; always logged):

- *instant pickup*: on the phone within 60 s of sitting back down
- *late night phone*: on the phone between 1 and 5 am
- *long break*: you come back after 15+ minutes away
- *day done*: you leave after 10 pm (once a night, with the day's totals)

Hand signs get a `gesture` line in the log too.

**Everyone has their own desk**: their own focus log, to-do list, Mac tracking switch and day pages, all in their own folder, `data/users/<username>/` on the Pi (`focus_log/`, `todos.json`, `mac_tracking.json`, `days/`). Usernames can't change, so neither does the folder. The Pi's cameras, the voice and the peace sign only feed **your** desk (the owner's); everyone else's desk sits in "Waiting" and says "No camera on your desk yet" until their own camera comes in a later step, and their Apps stay empty until then, because apps only count while you're working or on your phone. A member's Mac helper token reports to their own desk.

**The log** lives in `data/users/<you>/focus_log/`, one file per day (`2026-10-29.jsonl`), one JSON line per event: state changes, pickups, callouts, hand signs, the Mac's front app (and the site, for a browser), a day summary at midnight, and a `sample` line every 30 seconds with the latest detector numbers (person / phone confidence, face turn and tilt, plus the side camera's own numbers when you [run both cameras](#with-both-cameras)). Older files still have `snack` lines and `food` / `drink` / `side_food` numbers from when it tracked snacks, and `block` lines from when it had work blocks; the restart, the stats tool and the day pages just skip them. **Never frames or images.** It's gitignored. `DAYANPI_DATA_DIR` in `/etc/dayanpi.env` moves the whole data folder somewhere else.

Check it's filling up (in the commands in this guide, `ME` is your username, the folder's name under `data/users/`):

```bash
cd ~/Desktop/site-page/dayanpi
ME=yourusername
.venv/bin/python -m dayanpi.focus.stats              # today, on your desk
.venv/bin/python -m dayanpi.focus.stats --days 7     # the week, plus focus by hour of day
.venv/bin/python -m dayanpi.focus.stats --user sam   # someone else's desk
tail -3 data/users/$ME/focus_log/$(date +%F).jsonl   # the raw lines
```

If you moved the data folder with `DAYANPI_DATA_DIR` in `/etc/dayanpi.env`, your shell doesn't see that file, so point it at the folder: `DAYANPI_DATA_DIR=/your/folder .venv/bin/python -m dayanpi.focus.stats`.

**Routes** (all behind the sign-in). Every desk route answers for whoever is signed in: their own focus, to-dos, days, apps and Mac tracking, and members can change their own. Only the Pi's numbers, the camera, invites and accounts are yours alone. The `curl` lines in this guide run on the Pi and expect you to have signed in once, as in [Using the API from a terminal](MANUAL.md#using-the-api-from-a-terminal), which leaves your sign-in in `~/.dayanpi-cookies`.

| Route | What |
| --- | --- |
| `GET /api/focus` | Current state, today's totals, the last check's numbers, and today's timeline segments |
| `POST /api/mac/app` | `{"app": "Google Chrome", "site": "youtube.com"}` (site optional, a plain host name or nothing), sent by the Mac helper when the front app or site changes |

The focus status also rides along in every `/api/stream` update and in `/api/stats`, so the dashboard doesn't poll.

**The Mac helper** (`mac_helper/`) tells the Pi which app is in front on the Mac, and when that's a browser, which website, so "focused" can later be split into coding / docs / browsing / Slack. Setup is in `mac_helper/README.md`: make a Mac helper token in Settings and put it in the Keychain, try `--once` and `--dry-run`, then install the LaunchAgent so it runs in the background. The **On the Mac** card at the top of the page shows what's in front, big enough to read from across the room: the site when it's a browser (`youtube.com`, with "in Google Chrome" under it), the app otherwise (`Cursor`). It's meant to let anyone walking by see what you're on. If the helper hasn't checked in for 2.5 minutes (it checks in at least once a minute, even when nothing changes), the Mac is asleep or the helper is gone, so the card says **Not reporting** and that time stops counting.

What it records, and what it never does:

- **The app's name**, like `Code` or `Google Chrome`. A locked screen is `Locked`.
- **The site, only for Google Chrome, Brave, Edge and Arc**, and only the host name without `www.`: `youtube.com`, `mail.google.com`, `localhost`. That's what goes on the `mac_app` line and every `sample` line in the focus log, next to the app.
- **Never** a full URL, a path, a query string, a page title or a window title. The helper strips everything but the host name before anything leaves the Mac, and the Pi turns away anything that isn't a plain host name.
- **Never anything from incognito or private windows.** The helper asks the browser first, and if it can't confirm the window is a normal one, it sends no site. Safari can't tell a script which windows are private, so Safari never sends a site. Firefox has nothing a script can ask, so it doesn't either.

Logs from before sites existed just have no `site`, and everything still reads them fine.

**The on/off switch.** The **Pause** button on the Mac line at the top of your desk (or ⌘K's "Pause Mac tracking") pauses Mac tracking, and **Resume** turns it back on:

- **On the Pi, right away:** reports from the helper are dropped (no log line, no current app), the current app and site are cleared, and the line says **Mac tracking paused**.
- **On the Mac, within 10 seconds:** the helper stops looking at the front app and the browser entirely, and only asks the Pi every 10 seconds whether it's back on. Flip it on and it sends the app in front straight away.
- **It sticks.** Each desk keeps its own, in `data/users/<username>/mac_tracking.json` on the Pi, so restarts keep it. It's on until you first switch it off.
- **In the log** every flip writes a `mac_tracking` line with `"enabled": true` or `false`, and while it's off, each new day starts with one too. The day page doesn't count paused time toward any site, and says how long tracking was paused. Logs from before the switch count as on.

The routes, behind the login: `GET /api/mac/tracking` gives `{"enabled": true}` or `false`, and `POST /api/mac/tracking` with `{"enabled": false}` (a real true or false, nothing else) flips it. While it's off, `POST /api/mac/app` still answers 200, with `"enabled": false` in its reply, so the helper knows to stop.

**Deploy it:**

```bash
cd ~/Desktop/site-page/dayanpi
git pull origin main
sudo systemctl restart dayanpi
journalctl -u dayanpi -n 20 --no-pager     # look for "focus tracker running"
```

Then open the site: the big word at the top should flip to **Focused** within a couple of seconds of you sitting down.

## The pages

The site is a few pages inside one frame now (the look comes from the mockups in `design/mockups`, see `design/SPEC.md`):

| Page | Who | What's on it |
| --- | --- | --- |
| **Room** (`/`) | everyone | Everyone's seat, and how long the people here have focused today together. Where you land after signing in. Tap someone's seat for the quick peek. See [The room and sharing](#the-room-and-sharing-study-room-step-6-part-1). |
| **Their desk** (`/people/<username>`) | everyone | Someone else's desk, read-only, built from what they share. Your own name takes you to your desk. See [Seeing the others](#seeing-the-others-nudges-and-the-group-calendar-study-room-step-6-part-2). |
| **Desk** (`/me`) | everyone | Your day: the state, timer, timeline and totals with the Mac line at the top, then the to-do list with Apps next to it, and the calendar. |
| **Pi** (`/pi`) | you | **Cameras**: one feed at a time (the **Side** / **Front** button switches, and only the one showing streams), hidden behind a veil until you press **Peek**, with the boxes over it and the latest readings under it. Off your own Tailscale devices they're locked. Then **The Pi**: temperature, CPU, memory and uptime, rolling to each new number. An amber **Undervoltage** warning shows up there while the power supply sags. Members don't get the tab, and typing the address just lands them on their desk. |
| **Settings** (`/settings`) | everyone | A list of sections on the left (pills on a phone): Profile (name and password), Sharing (what the room sees of you), Camera (where your desk's checks come from, and for you where your room picture comes from), Voice and bedtime, Mac helper (the **Track apps and sites** switch, just for you, and the helper's tokens), and for you Rooms and people (invites, reset links and room names). |
| **Desk sign** (`/sign`) | everyone, signed in | Full screen, no frame: your state, its big timer and your current to-do, with the room's lamps along the bottom. Made for an old iPad standing on the desk. See [The desk sign](#the-desk-sign). |
| **Sign in**, **Join** (`/login`, `/join/<code>`) | anyone | Just the wordmark and the theme button on top. |

The frame around them:

- **The top bar:** the wordmark (its "d" is the tab icon's lamp, see below; click it to get to all four rooms at `/rooms`), the Room / Desk / Pi tabs (the white pill slides over to the one you pick), on the Room a little face for everyone who's here, ringed in their state color, the **⌘K** button (see below), the sun/moon button for the theme, and a round button with your initial that opens Settings and Sign out. It gets a teal ring while you're in Settings.
- **On a phone** (under 640 px wide) the tabs move into a frosted dock at the bottom: Room, Desk, a **+** that jumps straight to the new to-do box (from any page), and Settings. The Pi page isn't in the dock yet, so on a phone open `/pi` yourself.
- **Reconnecting:** when the live stream drops (the Pi restarting, the Wi-Fi blinking), an amber **Reconnecting** chip shows next to the wordmark and the Desk and Pi pages (and the Room's seats) dim until it's back. The old Live badge is gone: no chip means it's live.
- **Switching pages** cross-fades with a small rise. With Reduce motion on (on a Mac: System Settings → Accessibility → Display → Reduce motion) nothing slides: pages just fade and the tab pill jumps.
- **Toasts:** little frosted pills at the bottom right (on a phone, centered just above the dock). One at a time, gone after 4 seconds. You get one when a hand sign other than peace fires (peace has its own pill, see [Hand signs](#hand-signs)), and when the Mac tracking switch couldn't reach the Pi (the switch flips back on its own).
- **The tab icon** is a lowercase "d" whose round part is your lamp: your lamp color while you're focused (teal until you pick one in Settings → Sharing), orange on your phone, purple away, gray when it's unknown or you're signed out. It changes the moment your state does, and in a hidden tab it still checks every 10 s for the first hour, so the tab turns orange when you pick up your phone while you're in another one. The files are in `web/public/assets/` (one SVG per state, and one focused SVG per lamp color, `icon-working-<color>.svg`, plus a 32 px PNG and a 180 px home screen icon of the teal one).
- **The wordmark's d** is the same lamp: a filled circle in the tab icon's color for the round part, the stem running through its right side, on the top bar, sign-in, join and the desk sign. It follows the same state as the tab icon (gray signed out or before the first state comes) and eases to a new color over 0.4 s, or switches at once with Reduce motion on. Screen readers read "dayanpi". `findLampColor` in `web/src/hooks/useTabIcon.ts` picks the color as a CSS variable and `components/shared/Wordmark.tsx` draws it inside `.icon-palette`, which gives it the dark theme's shades in both themes, the same as the icon. A white lamp is the wordmark's own ink, so it reads as a plain d. The lamp colors and their two shades live in `dashboard.css`, next to `--work`, `--phone` and `--away`.
- **Only the Room and the Desk download up front.** Settings, the Pi page, sign-in, join and the ⌘K box load the first time you open them.

### The desk sign

`/sign` turns a spare iPad (or any screen) into a sign for your desk: your state in its color ("Focused", "On your phone", "Away") with a slowly breathing dot, how long you've been in it in big numbers, and the to-do you're on under that. Along the bottom is a little lamp for everyone in the room, lit while they're working or on their phone and dim while they're away (yours is always lit, in your color), plus a dashed ring for each open seat, with how long the people here focused together at the top right. A soft glow in your state's color breathes under it all, every 8 seconds. It follows the theme like the rest of the site and goes still with Reduce motion on.

Setting it up on the iPad:

1. Open **https://dayoon.tail279594.ts.net/sign** in Safari and sign in (it's signed-in only, like everything else; a sign-in lasts 30 days and every visit pushes it back).
2. Share → **Add to Home Screen**, then open it from there, so there's no address bar.
3. Stand it up and plug it in.

It keeps the screen awake by itself (the browser's Wake Lock, iPadOS 16.4 or newer), and asks again every time the page comes back into view, since the iPad lets go whenever you switch away. On an older iPad that can't, nothing goes wrong, it just sleeps as usual: set Settings → Display & Brightness → **Auto-Lock → Never** while it's on the desk. If the Pi restarts or the Wi-Fi blinks, the middle and the lamps dim until the stream is back.

### ⌘K and the keyboard

Press **⌘K** (or **Ctrl+K** on Windows and Linux) anywhere, even while you're typing, or click the ⌘K button in the top bar. A box opens: start typing to narrow the list, use ↑ and ↓ to pick, **Enter** to run it, **Esc** to close. Pressing ⌘K again closes it too.

| Command | Key | Who |
| --- | --- | --- |
| Add a to-do (puts the cursor in the new to-do box on the Desk, from any page) | **N** | you |
| Go to Room | **G** then **R** | everyone |
| Go to Desk | **G** then **D** | everyone |
| Go to Pi | **G** then **P** | you |
| Go to Settings | **G** then **S** | everyone |
| Switch theme | **T** | everyone |
| Pause Mac tracking, or Resume when it's paused (same as the button on the Mac line) | | you |

The single keys only work when you're not typing in a box, so typing "n" into a to-do never jumps anywhere. For the **G** ones, press the second key within a second. A phone has no ⌘K button (it has the dock instead), but a keyboard plugged into it still opens the box.

## The room and sharing (study room step 6, part 1)

`/` is your room: a seat for each person sitting in it (up to 6), yours first and called **You**. When nobody else is sitting with you it says **Just you for now** under your seat (invites are in Settings → Rooms and people). There are four rooms; see [Rooms](#rooms) for picking one.

Each seat has:

- **The lamp**, a glow in their state color: teal and slowly breathing while they work, orange and quicker on the phone, none when they're away or offline.
- **Their initial** in the middle. Video comes in step 7, so for now every seat shows the initial.
- **Their name and a live timer** for how long they've been in that state. That's their status, and it always shows.
- And only what they share: **today's total** (the chip at the top left), **the current to-do** under the name (with "paused" while they aren't working on it) and **the app** after it (or "github.com in Chrome" when they share sites too; a phone's seat leaves the app off), and **the to-dos-done bar** along the bottom.

**Who's here:** anyone with the site open (the page keeps the live stream open while its tab is showing) or whose camera checked them, in the last 2 minutes. That means your desk is always here while the Pi's camera runs, away or not. Someone who isn't here holds no seat, so they drop out of the room until they're back. Up top it says how many are here and how long the people here have focused today together ("7h 05m / 3 of 6 here · focused together today"), counting only the people who share their focus time. With just you, it's your own time and "just you · focused today".

### Rooms

There are four rooms, **Library**, **Café**, **Studio** and **Late night**, with six seats each, and room for 24 accounts in all. Your desk comes with you wherever you sit: your to-dos, your day and your camera don't care which room you're in.

- **Picking one.** The first time (and any time you're in no room) `/` shows **Pick a room**: the four room names, big, each with a small line saying who's in it and how full it is. **Last time** marks the one you sat in last, **Talking** lights up while someone in there is talking to everyone, and a full room is greyed out with **Full**. Hover a room and the others fade back while its line fills in with who's there, today's focus and **Take a seat**. On a phone that line always shows who's there. Click one and you're in: the other names slide away and the one you picked shrinks into the room's name at the top.
- **Switching.** The room's name sits over the big total. Click it for the four rooms (yours checked, a full one greyed out), **All rooms** (the picker again, at `/rooms`) and **Leave**, which takes you back to the picker.
- **Coming back.** Your room is saved (`data/users/<name>/room.json`), so you land straight back in it. A seat only holds while you're here, though: first come, first served. If your room filled up while you were gone, you get the picker instead.
- **How the room looks.** Your room fills the window and never scrolls. Everyone's seat is the same size, as big as it can be (between 5:4 and 16:9 on a computer): one alone, two side by side, then 2+1, 2x2, 3+2 and 3x2. When someone sits down or leaves, the seats slide over and resize instead of jumping. A phone stacks up to three in one column, then goes two across. Alone, you get your seat and a quiet "Just you for now" line under it.
- **Renaming them (owner).** Settings → **Rooms and people** → **Rooms**: type a new name in a room's box and click away (or press Enter). Up to 32 characters. Everyone sees it within a second.
- **What stays in your room.** The seats, the faces up top, the sidebar and bottom bar, talking, smooth video, nudges and your desk sign are all just your room. Their desk pages still work for anyone (`/people/<name>`), with only what they share, as before.

For changing it: `dayanpi/focus/rooms.py` has the four rooms and their names (`data/rooms.json`, renamed through owner-only `PATCH /api/rooms/<id> {"name"}`), `desks.seat_desks` decides who holds a seat every second, and `POST /api/room/sit {"room": 1-4}` / `POST /api/room/leave {}` move you (sitting down in a full room is a 409). Every seat in the stream says its `room` (null when they hold no seat), and the stream's `room` has `rooms` (each with `id`, `name`, `talking`) and `seats_per_room`.

### What each person shares

Settings → **Sharing**. Status is always on. **Focus time**, **To-do list** and **History** (your past days) start on; **Apps**, **Sites** and **Video** start off, and Sites only counts while Apps is on. Next to the switches is **What the room sees**: your seat exactly as everyone else gets it, straight from the Pi, so it changes the moment you flip something. History shows on their desk page (part 2, below); Video is the seat's small picture (step 7, below). **Nudges** (on to start) is whether others can nudge you. Your own desk always shows you everything.

### How it's enforced (for changing it)

The Pi decides, not the page. Each desk keeps its switches in `data/users/<name>/sharing.json` (`dayanpi/focus/sharing.py`), and `share_parts()` in there is the one gate everything about another person goes through: every part (a seat's to-do, their desk's apps, the day dialog's group line...) is listed in `NEEDS` with the switches it needs, and a part whose switches aren't all on is never even made. A new part that isn't in `NEEDS` is an error, so nothing new slips out without saying what it needs. Once a second the Pi builds every seat with it (`app.build_room`) and puts that in every stream event as `"room"`; `POST /api/sharing` answers with your seat built the same way, which is what the preview shows. Their desk (`GET /api/people/<username>`) and the group line on `GET /api/days/<day>` go through it too. No route hands out anyone else's whole desk.

## Seeing the others, nudges and studied with (study room step 6, part 2)

### Who's here, on every page

On the Desk, the Pi page and Settings, who's here in your room sits next to your page, while you're sitting in a room and once anyone else has an account:

- **From 1280 px wide: the sidebar** ("In the room"). Each person here gets a row: their state and timer, the current to-do with its time and "paused" while they aren't working on it, the app (and site), a dot per to-do (filled when done) and today's total, each only if they share it. At the bottom: how long the people here have focused together today, and **Open the room →**. The button at the top folds it to a column of faces, and it stays folded (it's remembered in this browser).
- **Below that, down to a phone: the bottom bar**, a frosted pill along the bottom with each person here (face, name, timer, to-do, app) and a button for the room. It only shows while someone else is here.
- **On a phone** there's neither: the dock has the room.

Clicking anyone opens their desk.

### Their desk

`/people/<username>` is someone's desk, read-only, built from separate pieces, each only if they share it: **video** (their once-a-second picture, or their initial while there's none), **Today** (focus time, phone time, pickups and the timeline), **To-do**, **Apps** (with a browser's YouTube part in red when they share sites too), **Sites** and **History** (this month's calendar and how long they've focused since joining). A line at the top says what they share. When a piece is off, the rest fill the row; when they flip a switch while you watch, that piece fades in or out and the rest slide over. Their state and timer are live off the room stream; the pieces come from `GET /api/people/<username>`, asked again the moment what they share changes and every 30 s. Your own name goes to your desk.

### The quick peek

Tapping someone's seat in the room opens the quick peek: what they're working on, their day, their to-dos and today's apps (each only if they share it), **Nudge**, and **Open <name>'s desk →**.

### Nudges

Someone in your room who's been on their phone for 5 minutes or more gets a **Nudge** button: a bell on their seat, and a button in the peek and on their desk. Press it and their speaker says "Dayan says put the phone down": the Pi's speaker for you (where your peace sign speaks), their own computer for anyone else, the same way their peace sign plays (step 5). They get a toast with it, two rings leave their seat for everyone in the room to see, and you get a "Nudged Sam" toast. A person can only be nudged once every 10 minutes, by anyone; until then the button stays greyed and says how long is left. Anyone can turn **Nudges** off in Settings → Sharing, and then the button doesn't show for them at all. The Pi checks all of this again (`POST /api/nudge`): yourself is a 400, someone not in your room a 409, not on the phone 5 minutes or nudges off a 409, too soon a 429 with Retry-After. Nudges are kept in memory, so a restart forgets the last one.

### The seats' small pictures (study room step 7)

With **Video** on (it starts off for everyone), your seat shows a picture of you, about once a second, while you're working or on your phone. Away or unknown, there's no picture, just your initial. Each new frame fades in over the last one, so it feels like a calm live photo rather than video. Settings → Sharing → Video is the only switch for it (your seat used to have a button too). You see yourself as in a mirror (your live camera and your picture on your seat, and Settings' preview), and everyone else sees you the true way round, like a video call. That's only CSS on the page (`.is-mirrored`): the frames the models check and the pictures the Pi gets are never flipped, so the detector and hand signs see exactly what they did. The quick peek shows it in the person's face, their desk in its camera tile, and Settings' preview in your seat.

Where the picture comes from:

- **A friend's laptop:** the camera in the app ([below](#the-camera-in-the-app-study-room-step-4-part-2-moved-into-the-site)) cuts its 1280×720 camera to a 640×360 JPEG and sends it with its next reading, but only while the Pi's last answer said `send_picture` (Video on and at the desk). Their own seat shows their camera live instead, straight from the camera, so it never fetches their own picture back.
- **Your desk, picture from the Pi** (Settings → Camera → Room picture from; until you pick, it follows where your checks come from): the Pi takes the picked camera's latest frame once a second (Front by default; Side falls back to the front while the side camera is missing or has sent nothing for 3 s, `app.find_picture_camera`), cuts it to 16:9 and shrinks it to 640×360 (`focus/pictures.py`). The webcam is 640×480, so that's its full width with the top and bottom cut off. Your full feeds (`/video`, `/video/side`, the Pi page's peek) don't change and stay behind the camera lock; this is a separate small copy that only exists while you've turned Video on. It works while the browser tracks you too, since the cameras keep capturing then. See [pi-camera.md](pi-camera.md#your-seats-picture).
- **Your desk, picture from this browser while the Pi tracks you:** your seat's Turn on camera starts a picture-only camera: the same worker, but it loads no models and checks nothing. Once a second it posts the picture alone to `POST /api/track/picture` (or `null` to ask, when the last answer said not to send one), and the Pi keeps it the same way it keeps a reading's picture. The route is owner only (not in `MEMBER_WRITES`), and a 409 unless your picture is the browser's. With the browser tracking you and the picture from the Pi, readings stop asking for a picture and never touch the Pi's one.

What the Pi enforces (the page can't get around any of it):

- It keeps only the latest picture per person, in memory (`Desk.picture`), never on disk, and drops it the moment Video goes off, the tracker pauses, or a reading says away or unknown.
- A picture that arrives with Video off, or away, is dropped. Anything that isn't a real JPEG of at most 640×360 and 44 KB is dropped too, and the reading still counts. The browser doesn't even send one over 44 KB, since that much base64 would make the whole reading a 422. A reading with the biggest picture is about 60 KB, so it still fits under the Pi's 64 KB cap on writes.
- `GET /api/people/<username>/picture` goes through the same gate as everything else (`share_parts`, the `picture` part needs Video): it answers only while they share video, are at the desk and the picture is at most 3 s old, otherwise a plain 404. It's signed-in only, like every `/api/` route, and `no-store`. The room stream only says when there's a new one (`picture: {at}`), and the page fetches each frame once.

**How big:** the quality is the smallest of 0.6, 0.7 and 0.8 that still looks sharp on a seat on a 2× screen. On the three real desk frames in `focus_check/`, cut to 640×360, all three looked the same at seat size (a 580 px seat stretches 640 pixels anyway; only the drawn-on labels showed a little ringing at 0.6), so it's 0.6: 19.5–19.8 KB a picture while someone's at the desk (Chrome and the Pi's OpenCV came out within 0.5 KB of each other; 0.7 was 23.5 KB, 0.8 was 29.4 KB). As base64 in a reading that's about 27 KB. The end-to-end run below served 21 KB pictures.

With all four of you on the Room, each picture fetched once a second:

| | today (640×360, 0.6) | before (320×180, 0.5) |
| --- | --- | --- |
| into the Pi | about 81 KB/s (3 laptops sending a reading with a picture; 108 KB/s if your desk's on a browser too) | about 26 KB/s |
| out of the Pi | about 260 KB/s (13 pictures a second: each laptop fetches the 3 others, you fetch all 4), 320 KB/s at most (everyone watching from somewhere that isn't running their camera, like a phone) | about 106 KB/s |
| both ways | about 340 KB/s, 430 KB/s at most | about 130 KB/s |

Funnel's limits aren't published. If pictures start lagging over Funnel, 480×270 would roughly halve all of that (`PICTURE_WIDTH`/`PICTURE_HEIGHT` in `focus/pictures.py` and `web/src/lib/track.ts`).

### Studied with

A day's popup has a **Studied with** row: a chip per person (their initial ringed in their lamp color, their name, and the minutes you were both focused at the same time that day). `app.list_studied_with` replays both desks' focus logs for that day (`days.count_overlap_seconds`: one walk through both lists of working segments) and only keeps overlaps of `STUDIED_WITH_MIN_S` (5 minutes) or more. It goes through `share_parts` with its own `studied_with` part, which needs focus time and history, so someone who keeps either private never shows up and their log isn't even read. Their name and lamp go through the gate too. Nobody to list, no row. It replaced the old "Also focused" line, which had everyone's total.

### Talking in the room

People in a room talk to everyone in it, or to one person there, with their voice going through the Pi (RoomV2.dc.html's talk moments). Nothing outside the Pi is involved, and the Pi never decodes, keeps, logs or writes any audio: it only passes frames on.

**The socket.** Every signed-in page keeps one WebSocket open, `/api/talk` (`hooks/useTalk.ts`, from the frame, so you hear the room on any page). The session middleware only sees HTTP, so `app.WebSocketGate` still closes every other WebSocket handshake, and the talk route does the middleware's check itself before it accepts: `auth_routes.find_viewer` on the session cookie (a Mac token never counts), and the page's `Origin` must be this site (`app.is_same_origin`), so another site's page can't open one with a visitor's cookie. No session, an expired one, a removed account or another origin all get the handshake refused (a 403). An open socket checks its session every `TALK_SESSION_CHECK_S` (2 s) and closes once it's gone (signed out, a password change, the account removed).

**The frames** (`dayanpi/focus/talk.py`). The browser encodes the mic with WebCodecs' `AudioEncoder` as Opus (mono, 24 kbps, 20 ms frames, from the mic's `MediaStreamTrackProcessor`) and sends `[target length][target username, empty for everyone][one Opus frame]`. The Pi's `TalkRoom.route` hands each frame to everyone sitting in the talker's room but the talker who has **Hear the room** on, or to the one person (only if they're in that room too) if they hear the room and take **direct talk**, as `[0 for everyone or 1 for you][sender length][sender][the frame]`. Each listener has a queue of `LISTEN_QUEUE` frames (half a second); a listener who can't keep up loses frames instead of falling behind.

**Limits.** One socket per person: a newer one (another tab) takes over and the old one closes with 4001, which the page doesn't retry. A frame over `FRAME_MAX_BYTES` (400 bytes; a real one is about 60), a target over 32 bytes or not UTF-8, a text message or anything cut short closes the socket (1007). A talker gets `FRAMES_PER_S` (50) with a burst of `FRAME_BURST` (100, two seconds' worth for a connection that stalled and caught up); past that their frames go nowhere and the journal says "talk limit hit for <name>" once a minute at most.

**Who gets the buttons.** A seat says `"talk": true` (`share_parts`' `talk` part, which needs both `hear_room` and `direct_talk`) when its person would hear direct talk, and only then do others get the "Talk to <name>" mic on that seat (it shows on hover or keyboard focus) and in the quick peek. If that person leaves or switches either off while you talk to them, your mic stops. Your own seat says "To everyone" or "To <name> only" while your mic is on, and theirs gets a soft ring; a seat talking to you shows "To you" (or "To everyone") with bars for `TALKING_FOR_S` (0.6 s) after the last frame. The bars follow how loud the voice really is: your own from your mic, everyone else's from their decoded sound (`lib/talkLevel.ts`, which pushes the level straight into a CSS variable, so nothing re-renders).

**Playing it.** One `AudioDecoder` per talker decodes into an AudioWorklet (`web/public/assets/talk-player.js`) that keeps a short queue per talker, starts each once it holds 80 ms and never lets one pass 250 ms, and mixes them. The `AudioContext` runs at Opus's 48 kHz. Browsers only play sound after a click on the page, so it's made inside your first talk click if there is one, and otherwise wakes on the next click or key (turning on your camera counts).

**The mic** is only asked for on the first click of a talk button, never on page load. It stays on while you move between pages (the Desk, Settings, someone's desk), with a teal mic pill in the top bar that shows your level and stops it on a click. It stops (the browser's mic light goes off) when you press Esc on any page (unless you're typing in a field), click the stop button or the pill, or close the tab (`hooks/useMicStops.ts`). Without WebCodecs Opus (Chrome only, like the tracker) the talk buttons are hidden and the Room says "Talking needs Chrome".

uvicorn needs the `websockets` package for any of this (in requirements.txt). The page reconnects 3 s after a dropped socket, but never after a 1007, 1008 or 4001.

### Smooth video

With `DAYANPI_SMOOTH_VIDEO=on` the seats play real video, sent browser to browser with WebRTC; without it, nothing changes and nothing outside the Pi is involved (see [Smooth video](MANUAL.md#smooth-video) for turning it on and what Cloudflare sees).

**The Pi's part** (`dayanpi/focus/smooth_video.py`). `GET /api/rtc` tells a signed-in member's browser whether it's on and which ICE servers to use: nothing at all while it's off (the page has no outside server in it then; a test checks the built bundle), Cloudflare's STUN (`stun:stun.cloudflare.com:3478`) when it's on, and Cloudflare TURN credentials too when `DAYANPI_TURN_KEY_ID` and `DAYANPI_TURN_API_TOKEN` are both set. `TurnClient` POSTs `https://rtc.live.cloudflare.com/v1/turn/keys/<key>/credentials/generate-ice-servers` with the token as a Bearer and a 4 h ttl, keeps the answer until 15 minutes before it expires, and after a failure waits a minute before asking again; it logs only the HTTP status, never the token or the credentials. The signaling (offers, answers, ICE candidates) rides on the talk socket as text, `{"to", "signal"}` in and `{"from", "signal"}` out, passed unread to the one person it's for if they're connected and in the same room (`TalkRoom.relay`, at most 16 KB a message, 20 a second with a burst of 100); while smooth video is off, text still closes the socket.

**The browser's part** (`hooks/useSmoothVideo.ts`, in the frame). One `RTCPeerConnection` to each person here in your room, a full mesh of at most five, with one video transceiver each way. The alphabetically first of each pair makes the offer; the other says hello (on arriving, or coming back, and again every 15 s until an offer comes) to get a fresh one. Every offer has a session id that its answer and candidates carry, so a crossed hello can never tie two setups together, and a connection that isn't up within 20 s counts as failed (a signal got lost). Each sender carries the camera track the tracker already has open (`camera.preview`), never a second camera and never a changed track, so the frames the models check are exactly the same; `RTCRtpSender.setParameters` caps it at 640×360 (`scaleResolutionDownBy` from the track's own size), 30 fps and 600 kbps, and WebRTC steps down from there. `lib/smoothVideo.findSendingTrack` decides when your camera goes out: smooth video on, your camera on, your room picture the browser's, Sharing → Video on and you working or on the phone; otherwise every sender gets `replaceTrack(null)` at once, and picks the track up again when you're back.

**The seats.** Someone else's seat plays their stream (`SeatVideo`) over their picture, fading in once it plays, but only while the Pi's seat still has a picture (Video shared, here, at the desk), so hidden stays hidden even before their browser stops sending. What they'd show without it stays underneath until the video plays (their picture a second, or my seat live from the Pi, see below), and comes back whenever it stops: the track goes quiet, no new frame comes for about 2 s (a browser that stops sending never mutes the track on the other end, so the frames themselves are counted, with `getVideoPlaybackQuality`), or the connection fails (no direct path and no TURN), after which that pair tries again in 15 s. A connection is up with everyone here whether or not their browser sends anything, so a seat whose video never plays, like mine with the Pi's camera as its picture, just keeps what's underneath. Your own seat keeps showing your camera straight from it, mirrored, as before.

**My seat from the Pi's cameras.** My seat, with a Pi camera as its room picture, never sends WebRTC (the Pi has no browser). Instead, while smooth video is on, the Pi streams that same small picture itself at 10 frames a second: `GET /api/people/<username>/live`, a `multipart/x-mixed-replace` of 640×360 JPEGs (about 20 KB each, so roughly 200 KB/s per person watching). Each camera frame gets shrunk once (`pictures.LiveShrinker`), however many people watch, so more viewers cost bandwidth, not CPU. The seat says so with `picture.live`, and the page (`SeatLive` in `room/SeatPicture.tsx`) reads the stream with one fetch, decodes only the newest frame onto a canvas and fades it in over the picture a second, which stays underneath until the frames have faded in and comes back if they stop for 2 s; a stream that ends gets tried again after 3 s while the seat is still live. It's on the seat, the quick peek and the desk page's camera tile, mirrored on my own seat like my picture is.

It goes through the exact same gate as the picture (`find_shared_picture`: Video shared, here, at the desk), checked again every second, so turning off Video, walking away or going back to the browser's picture ends the stream within a second. Each person can have 3 open at once (a 503 past that), and it's a 404 for anyone whose seat isn't live. While smooth video is off, nothing changes: the seat stays a picture a second.

**Measured** with four Chrome processes on one Mac, signed in as four people, each with a fake camera made from a real desk frame: every seat played the other three at 27 to 29 frames a second, and each laptop sent three streams at 640×360 and 30 fps, **about 1.8 Mbps up** (600 kbps a stream; a real webcam's picture may come in a bit under the cap). A full room of six means five streams each, so about 3 Mbps up; that hasn't been measured yet. Hiding took the seat off the others' screens in about a second, and the hider's browser stopped sending about 1.3 s after the click, with four trackers busy on one machine; away and camera off stopped it too. A browser that could only use a relay, with no TURN set, kept everyone's picture a second.

## With both cameras

With `DAYANPI_CAMERA=both` (setup is in [Using both cameras](pi-camera.md#using-both-cameras)) one camera faces you straight on and the other watches from the side (the webcam in front unless `DAYANPI_FRONT_CAMERA=picamera`), so it can catch what the front misses, like a phone in your lap. With one camera none of this applies, and the log lines stay the same as ever.

Every check grabs a new frame from each camera and gives each one its own full scan, so each camera's zoomed phone pass is around the person that camera sees. The two results then become one reading for the tracker:

| What | Comes from |
| --- | --- |
| People, phones | Both cameras (each camera's phones only count near that camera's own view of your hands) |
| Face turn and tilt, hand signs | The front camera only, because they assume the straight-on view |

What that means day to day:

- **You count as there if either camera sees you.** So **away** needs both to lose you, and someone walking through the side view can hold it off.
- **A phone in your hand that either camera sees counts.** That's the point, but a false alarm from either one counts too. With the hand models in, the side camera has to see your hand on the phone too. The cutoffs were tuned on front-view frames, so watch for pickups that didn't happen.
- **The side camera has to see you first.** It only does the zoomed phone pass when it finds a person at 0.5 or above. If it only catches part of you, a phone in your lap never gets looked at. `side_person` in the log tells you.
- **A stuck camera just drops out.** Its frames stop counting and the other camera carries on, same as a frozen camera today. With only the side camera working, you get people and phones but no face numbers or hand signs. With neither, it goes to **unknown** after 30 s.
- **A dead front camera doesn't look dead.** The tracker keeps running off the side camera and the card looks normal, but hand signs stop. What gives it away is the front feed stopping and `camera read failing` in the journal.

**Which camera caught it?** Sample lines gain `side_person` and `side_phone`, the side camera's own best numbers. The usual `person` and `phone` are the best of both cameras, so if `phone` is higher than `side_phone`, the front camera saw it better. If they match, the side did at least as well. No `side_` fields means the side camera gave no frame for that check. Samples only come every 30 s, so they show the long stretches, and a quick pickup can fall between them.

```bash
cd ~/Desktop/site-page/dayanpi
grep '"sample"' data/users/$ME/focus_log/$(date +%F).jsonl | tail -3
curl -s -b ~/.dayanpi-cookies localhost:8000/api/focus | python3 -c "import json, sys; print(json.load(sys.stdin)['last_check'])"
```

**Timing.** A scan takes about 185 ms on the Pi, so two come to about 370 ms, and a stuck camera adds up to 0.2 s while it waits for a frame. `ms` in the sample lines and "~X ms each" on the card are both scans added together. Checks still run once a second as long as a check stays under 1 s. If it reaches about 1.5 s (a hot Pi slowing itself down, say), the boxes over the video start flickering, because the page hides boxes older than 3 s. The scans use all four cores, so keep an eye on the Temp tile too.

## To-do list

One running to-do list on the left of your desk page, under the totals, with Apps on its right (on a phone, Apps goes under it). It carries over from day to day.

- **Each row** has a checkbox, the text, its priority chip (open rows), the time it's collected (a dash before it has any), and a button on the right.
- **Priorities.** Every to-do is High, Medium, Low or none. New ones start as none, and so did everything saved before priorities came in. The chip shows a colored dot and "High ▾" (red, yellow or gray), or an outlined "Priority ▾" with none; click it (or Tab to it and press Enter) for a small menu with the four and a check on the current one. On a phone the chip is just its dot, since the row has its time and button too. The open list is sorted High first, then Medium, Low and none, and inside a priority it keeps your order (drag it on the Room's notepad). Priorities are only for you: your desk page for the others (`/people/<you>`) and the room never get them, and neither do the focus queue's times.
- **Start** makes that item the one you're on: its row gets a light tint, its time turns the state's color, and the button turns into **Working** (green, with a blinking dot) while you're focused, or **Paused** while you're on your phone or away. Click Working or Paused to stop it, so nothing's current. Only one item is current at a time, and it only collects time while you're **focused**, so phone and away time never count.
- **Next to the title:** how many are open (the number rolls when it changes), or "Start one to collect its time" when nothing's current.
- **Check it off** and it slides down into **Done**, ticked and crossed out, and the rows under it close up. Uncheck it and it slides back. Checking off the current item stops its clock.
- **All done.** Check off the last open item and a burst of confetti falls over the list once, and "All done. Nice." shows in green until you add another one (or uncheck one). Not when the page opens on a finished list, not when the list was empty to begin with, and not when you delete the last one. With Reduce motion on there's no confetti, just the line.
- **Add** with the "Add a to-do" line at the bottom: type and press Enter, and the new row rises in. **N** or ⌘K's "Add a to-do" puts the cursor there from anywhere (so does the **+** in the phone dock).
- **Edit** by clicking an item's text: Enter or clicking somewhere else saves, Esc cancels.
- **Delete** with the small × just past the end of a row. With a mouse it shows when you point at the row (or Tab to it); on a phone or a touch screen it's always there, in gray.
- **It answers right away.** Every click shows up straight away, before the Pi replies. If the Pi doesn't take it (it's restarting, or the Wi-Fi blinked), the row goes back to how it was and a little toast says so. A new item shows up once the Pi has it (a moment), and if that fails your text goes back in the box.
- **Members** see the list and what's current, but get no checkboxes, buttons or add line.
- The old "Today" list of state changes is gone: the timeline at the top shows the same thing.
- **Midnight.** Done shows what you finished today. At local midnight those items leave the list, and that day's [calendar page](#calendar) keeps them. Unfinished ones stay put.
- **Where it lives.** `data/users/<username>/todos.json` on the Pi: everyone has their own list. Every change saves right away, written to a temp file and swapped in, so a power cut can't leave half a file. Collected time saves every 30 s, so a crash loses at most that much. If the file ever can't be read, the app moves it to `todos.json.broken` and starts empty instead of saving over it.
- **The log.** Each add, check, uncheck and change of current item writes a `todo` line to the focus log (`"action"`: `added`, `done`, `undone` or `current`) with the item's `id`, `text` and `seconds` so far. Edits and deletes aren't logged. The restart and the stats tool skip these lines.

The routes, all behind the login: `GET /api/todos` for the list, `POST /api/todos` with `{"text": ...}` to add, `PATCH /api/todos/<id>` with any of `text`, `done`, `current`, `priority` (`"high"`, `"medium"`, `"low"` or `"none"`, anything else is a 422), `plan_minutes` (0 to 720, 0 = no time) and `break_minutes` (0 to 120) to change one, `POST /api/todos/<id>/move` with `{"before": "<id>"}` (or `null` for the end of the list) to move one, and `DELETE /api/todos/<id>`. Every stats snapshot carries the list too, as `focus.todos`, which is how the page keeps up.

```bash
curl -s -b ~/.dayanpi-cookies localhost:8000/api/todos | python3 -m json.tool
cat data/users/$ME/todos.json
grep '"todo"' data/users/$ME/focus_log/$(date +%F).jsonl
```

### The Room's notepad

Your to-dos come with you to the Room as a notepad (RoomV2.dc.html). Only you ever see it; nobody's seat changes.

- **From 1280 px wide** it's pinned to the window's right edge at full height, the same panel as the room sidebar on the Desk (`shared/EdgePanel`, dashboard.css's `.rail`), and the top bar, the total and the four seats (a 2 by 2 grid there) center in the space to its left. The button at its top folds it to a 76 px strip with two labeled buttons, **To-dos** (with how many it lists) and **FocusQ** (with the queue's stopwatch ring while one runs), each opening the panel on that side; the fold is remembered in this browser (`dayanpi.notepad`), like the sidebar's. Its left edge drags it wider or narrower (or focus the edge and use the arrow keys): 340 px to start, 260 px at the least and a quarter of the window at the most, remembered as `dayanpi.notepad-width`.
- **Below 1280 px** a **Notepad** button next to the room's total opens the same notepad as a sheet: from the right on a laptop, from the bottom on a phone.
- **What's on it:** what you're working on first, tinted, with Working while you're focused (Paused otherwise); then your other open to-dos, High first, then Medium, Low and none, each with its chip. Click a to-do's words to change them (Enter or clicking away saves, Esc puts them back), the same as on the Desk. Check one off and it goes to Done on your Desk. **Add a to-do** at the bottom adds one with no priority when you press Enter. A to-do with a [focus queue](#the-focus-queue) time shows it in small gray text.
- **Reorder** with the dots at the left of a row: grab them and the row lifts and follows your mouse or finger while the others slide out of its way, and it saves where you let go. It moves inside its priority (it can't jump to another priority, change its chip for that), or focus the dots and use the up and down arrows. Only the dots start a drag, so on a phone a finger anywhere else on the list still scrolls it. Top to bottom is the order the focus queue starts in, and the Desk follows it too.
- **Which priorities show** is Settings → **To-dos**: a switch each for High, Medium, Low and No priority, all on to start, kept in `data/users/<name>/notepad.json`. The notepad's header says which show ("All to-dos", "High and medium priority"...) with a **change** link there. What you're working on always shows, and a to-do you add from the notepad stays on it for that visit even if none is switched off, until you give it a priority. The Desk always shows every to-do.
- `POST /api/notepad` with any of `{"high", "medium", "low", "none"}` as true/false changes the switches; every stream event carries yours as `focus.notepad`.

### The focus queue

Your to-dos one at a time, each on a dial that fills against the time you planned for it (the Dial board, `design/mockups/FocusQ.dc.html`, with a moment picker for setup, running, over time, paused, break, all done and folded). It's the other side of the notepad's panel: the **To-dos** and **Focus queue** tabs in the panel's head switch between them (remembered as `dayanpi.room-panel`), and below 1280 px a **Focus queue** button sits next to the Notepad button and opens it as a sheet. Only you see it.

- **There's no separate list.** The queue is your open to-dos. Add a to-do and it's in the queue at once in its spot; check one off (here, on the notepad or on the Desk) and it's gone.
- **Its order.** It starts in the notepad's order: what you're working on, then High to none, and your drag order inside each priority. Then drag any task by its dots (in setup, or in Up next while it runs) anywhere in the queue, whatever its priority, or focus the dots and use the up and down arrows. That order is the queue's own: the notepad and the Desk keep sorting by priority, and changing a priority or reordering the notepad doesn't move anything in the queue anymore. A to-do the queue doesn't have yet (added since) slots in right after the one before it on the notepad. The order lasts until you close the summary (ending with nothing done keeps it, for the next try), and then the next queue starts from the notepad again.
- **Setting up.** **Start focus queue** lists everything with a time box each (0:00 to start). Type `1:30` or `45` (minutes), or pick from the menu next to it: every 5 minutes up to an hour, then 2h, 3h, 4h, 5h and 6h (type `1:30` for anything in between). Between each two tasks is a dashed **5m break** pill; click it for no break or 5 to 60 minutes. Times save as you set them, onto the to-do itself, so they're there next time. A small ring splits into one piece per task as you set them, **All done around** shows when you'd finish with breaks, and Start only unlocks (with one soft glow) once every task has a time. Setup stays open while you hop over to the **To-dos** tab (or close the sheet, or visit the Desk) to add something, and the new to-do is in the list when you come back. A reload starts over.
- **Running.** The top task sits in the middle of a dial: the stopwatch counts up, "of 30m" sits under it (click it to change the time), and a teal arc creeps round with a bead at its tip. The bead's glow swells once as each minute starts and otherwise holds still, since anything moving all the time costs battery. Past the plan the clock and bead go amber, the bead steps out onto a thin outer lap (one lap is 10 minutes over), one warm ripple goes out the moment it tips over, and **All done around** turns amber with "+Nm". **Done** and **Pause** are round buttons under it. **Up next** lists the next three with the break before each; their times and breaks change right there, and drag them by their dots to change what's next. "then N more" opens the rest, to drag any of them up (**Show fewer** folds it again). **Done** plays a short moment (the arc sweeps shut, a check pops, "Done · 18:05 · break next") and then the break comes in. **Pause** stops the stopwatch until **Resume**, and the clock blinks while it waits. The stopwatch is wall time you control, so it keeps going while you're on your phone (the to-do's own collected time still only counts focus).
- **Breaks.** A break drains its arc back the other way while a soft disc breathes (5 s in, 5 s out, with "Breathe in" / "Breathe out"). Under it is the next task on a card with **Start next**, which glows once the break's over. A next task with no break goes straight on.
- **To-dos added mid-queue.** A new one joins in its spot with **Set time** instead of a time, never blocking what's running. All done around leaves it out and says "+1 without a time". If the queue gets to it without a time, the break asks "How long will it take?" and Start next waits for an answer.
- **All done.** After the last task (or **End the queue** partway, if anything's finished) you get a summary: a ring drawn one piece per task (sized by the time it took, with any time over in amber), the total counting up in the middle, a few sparks, then planned vs over, breaks, and each task's time against its plan. **New queue** sets up the next one; **Close** puts it away. A summary left open goes away by itself the next day.
- **Folded,** the FocusQ button shows the running task's minutes (or Break / Done) with a ring filling up to its plan. Folding shrinks the dial into that ring, and unfolding grows it back out.
- **Where it lives.** Times are on the to-dos (`todos.json`'s `plan_minutes`, 0 = none, and `break_minutes`, the break before it, 5 to start). Where the queue is lives in `data/users/<name>/queue.json`: the phase (off, task, break, done), the task on the stopwatch, timestamps and pauses, what's finished, for the summary, and `order`, the to-do ids in the order you dragged the queue into (empty = the notepad's). It's all timestamps, so a restart picks up exactly where you were. Every stream event carries it as `focus.queue`, and the seat never does.
- `POST /api/queue` with `{"action": ...}`: `start` with `id` (from setup, a break or a summary), `done` with `next` (the next to-do's id or `null`), `order` with `order` (a list of up to 100 to-do ids; only open ones are kept, each once, and `[]` goes back to the notepad's order), `pause`, `resume`, `end` and `close`. It replies with the queue and your to-dos; something that doesn't fit where the queue is (a to-do that's gone, Done on a break) is a 409.

## Apps

Next to the to-do list (under it on a phone): one row per Mac app with how long it was in front, longest first, and a thin bar under each one. The longest app's bar is full width and the rest are their share of it. A browser's bar starts with its YouTube time in red, and its time says so too, like "58m · 11m YouTube". It's the top 8 apps, plus "Other apps" for everything else. The bars grow in when the page loads and when you switch ranges.

**Today** and **Week** pick the range (Week is the last 7 days including today), and the page remembers your pick. It refreshes every minute while the page is open. With nothing to show (or the Mac helper isn't running) it just says "Nothing from the Mac yet today".

It counts the same way as the day page: from the 30-second sample lines, only while you're working or on your phone, the Mac isn't locked, and Mac tracking isn't switched off. Both share one counter in `focus/days.py`.

The route, behind the login: `GET /api/apps?range=today|week` (anything else is a 422). It gives `{"range", "apps"}` with the apps sorted by time, most first: the top 8, then everything else summed into one last entry called "Other apps". Each app has `total_seconds`. An app that ever had a site in the range (a browser) also has `youtube_seconds` and `other_sites_seconds`. An empty range gives `"apps": []`.

```bash
curl -s -b ~/.dayanpi-cookies "localhost:8000/api/apps?range=week" | python3 -m json.tool
```

## Calendar

Every finished day gets its own page, on every desk: `data/users/<username>/days/YYYY-MM-DD.md` on the Pi. It's plain markdown, so you can open it in anything, and the names match Obsidian's daily notes, so you can point a vault at the folder. Each page has:

- **The numbers up top, as frontmatter:** focus, phone and away minutes, pickups, best streak and how many to-dos, plus `goal_minutes` on days you had a [daily goal](MANUAL.md#a-daily-focus-goal). Obsidian shows these as properties, and the calendar reads them back.
- **Totals:** the same numbers, readable, with a "Goal: 4h" line after Focus when you had a goal. The goal is the one you had when the page was written, which is just after that midnight.
- Pages written back when there were work blocks still have a **Focus blocks** section and a `blocks` number. Pages are never rewritten, so they just stay that way.
- **To-dos done:** what you checked off that day and how much time each one collected. Something you checked and then unchecked doesn't count.
- **Apps:** the top 10 Mac apps by time (a browser's YouTube part after it, like "Google Chrome: 1h41 (YouTube 22m)"), from the [Mac helper](#steps-2-to-4-the-tracker-runs-inside-the-site), and in Totals, **YouTube**: the time youtube.com (or m.youtube.com, music.youtube.com) was the tab in front, in any browser. No other site is counted. Only time at the desk counts: you're working or on your phone, not away, the Mac isn't locked or asleep, and Mac tracking isn't switched off (if it was, the Apps section starts with how long it was paused). It's counted from the 30-second sample lines, so it's accurate to about half a minute. YouTube minutes are in the frontmatter too (`youtube_minutes`). Days from before apps were logged just say "None".

It's all built from that day's focus log (the to-dos come from its `todo` lines), with the same math the restart and the stats tool use.

**When pages get written.** Once when the service starts, for every past day that has a log and no page yet (that's how the old days get filled in the first time), then again a few seconds after each local midnight for the day that just ended. Like the focus checks, it waits for the network clock first. A page is never written over, so if you edit one, your edits stay. Today never gets a file; asking for today builds its page live from the log.

**The calendar** sits under the to-do list and Apps, with the month's name and its total focus on top ("November · 41h 42m focused"). Each day shows its focus time and gets a darker green the more you focused (any focus, then 1 h, 2 h and 4 h and up). Today's number comes straight from the live stream, and today has an outline. The arrows move between months. New pages show up within 5 minutes, so yesterday appears a few minutes after midnight.

Click a day and its page opens in a popup (DayPopup.dc.html): the totals (focused, phone, away), the goal box if you had a goal that day, who you [studied with](#studied-with), the to-dos you finished that day with their time, and the apps. Apps are one row each with the time on the right and a thin bar for their share of the top app (a browser's YouTube part first, in red, on pages that have it). The top 5 show and the rest fold into "+N more", which opens them in place (Show less folds them back). Anything under a minute is left out. Older pages without the goal or the YouTube part still open fine. Esc, the ×, or a click outside closes it. Today works too, built live, and it refreshes every minute while it's open.

The routes, behind the login: `GET /api/days?month=YYYY-MM` gives each day's numbers for a month (today's live), and `GET /api/days/YYYY-MM-DD` gives one day's page as `{"day", "today", "markdown", "studied_with"}` (see [Studied with](#studied-with)). The name has to be exactly digits and dashes in that shape (anything else is a 422), so it can only ever read a file from your own desk's `days/`. A day with no page is a 404.

```bash
ls data/users/$ME/days/
cat data/users/$ME/days/$(date -d yesterday +%F).md
journalctl -u dayanpi --no-pager | grep "day pages"
curl -s -b ~/.dayanpi-cookies "localhost:8000/api/days?month=$(date +%Y-%m)" | python3 -m json.tool
```

## Hand signs

Hold up a peace sign ✌️ and the Pi gives you a quick rundown out loud: the time, how long until bed, what's left on your to-do list and what you finished today. That's a fixed sentence out of the box, or a friendlier one written by a small LLM on the Pi if you set one up. Both are in [What the peace sign says](voice.md#what-the-peace-sign-says). The page shows what it's saying in a frosted pill under the top bar while it talks (6 seconds with the speaker off), so you can tell it worked and read along. See [What the page shows while it talks](voice.md#what-the-page-shows-while-it-talks).

It runs on two small hand models (see [Where the models come from](#where-the-models-come-from)): one finds palms in the frame, the other finds 21 joints on the hand. Signs only come from the front camera, about once a second. (The hand models also look at the side camera's frame, but only for the [phone-in-hand check](#steps-2-to-4-the-tracker-runs-inside-the-site).) The code is in `dayanpi/vision/hands.py` (runs the models) and `dayanpi/vision/gestures.py` (finger rules and holds).

### Making the sign

- **Peace** = index and middle fingers up and spread into a V, ring and pinky folded. The thumb doesn't matter.
- A finger counts as **open** when its tip is farther from your wrist than its middle knuckle. That's distances, not directions, so a tilted hand still counts.
- The **V** matters: the two fingertips have to be at least 1.8 times as far apart as the two knuckles they grow from. Two fingers side by side, like on a mouse or resting on your cheek, don't count.
- Hold it for about a second. It fires once, and you have to drop it (two checks without the sign, so about two seconds) before it fires again. One check that misses your hand doesn't break a hold.
- Palm toward the camera, around chest or face height, works best.

### Checking it on the Pi

- **Peek** at the camera: a hand making a sign gets a box labeled `peace` (front camera only, since that's where signs fire). A plain hand gets no box. No `peace` box while you're holding the sign means the models aren't reading it.
- The journal says whether the models loaded: `hand models found: hand signs are on`, or `no hand models (...): hand signs are off` if a file is missing. Missing files just turn signs off; everything else keeps working.
- Each sign that fires writes `gesture: peace` to the journal and a `gesture` line with `"name": "peace"` to the focus log.
- The hand models add to each check. `last_check.elapsed_ms` in `/api/focus` includes them, so you can see what they cost.

```bash
journalctl -u dayanpi -n 50 --no-pager | grep -iE "hand|gesture|would say"
grep '"gesture"' data/users/$ME/focus_log/$(date +%F).jsonl
```

### Adding a sign

Three lines. A finger rule in `HAND_SIGNS` in `dayanpi/vision/gestures.py` (which fingers have to be open or folded; leave a finger out to ignore it), a hold time in `HOLD_SECONDS` in the same file, and what it does in `SIGN_ACTIONS` in `dayanpi/app.py`. The page shows a new sign in a toast with its name (`web/src/hooks/useGestureToast.ts`); peace is the one that gets the pill instead.

### Tuning

| Knob | Where | Default | What it does |
| --- | --- | --- | --- |
| `HAND_MIN_CONFIDENCE` | `vision/hands.py` | `0.8` | How sure the hand model has to be. Lower it if there's no `peace` box while you're clearly making the sign, or no phone box while you're holding your phone. |
| `PALM_MIN_CONFIDENCE` | `vision/hands.py` | `0.6` | How sure the palm finder has to be before the hand model even looks |
| `NEAR_HAND_MARGIN` | `vision/hands.py` | `0.25` | How close a phone has to be to a hand to count, in hand lengths. Raise it if phone time stops counting while you're holding it; lower it if a phone next to your keyboard counts. |
| `HOLD_SECONDS["peace"]` | `vision/gestures.py` | `1.0` | How long you hold it |
| `V_SPREAD` | `vision/gestures.py` | `1.8` | How wide the V has to be (fingertip gap over knuckle gap). Raise it if it still goes off by accident; lower it if a real peace sign gets no `peace` box. |
| `SPOKEN_MAX` | `focus/coach.py` | `5` | How many to-dos of each list it reads before "and N more" |

## The camera test (study room step 4, part 1)

Before anyone else's desk gets a tracker, we need to know their laptop can run the Pi's models in Chrome, once a second, without cooking itself, and keep doing it when the tab isn't in front. `/track/test` measures exactly that. Nothing from it reaches the Pi: no frames, no numbers. The numbers stay on the page until they press **Copy** and send them to you.

### How they run it

1. Turn on Funnel if they're not on your tailnet (see the [manual](MANUAL.md)), and send them an invite from Settings.
2. They sign in on a laptop, in **Chrome** (it needs Chrome's camera-frame reader; Safari and Firefox get a "needs Chrome" line), and open **https://dayoon.tail279594.ts.net/track/test**. Typing the address matters: the page needs a full page load to get its headers, so there's no link to it from the other pages yet.
3. **Start the test**, allow the camera. The first visit downloads the three models (about 18 MB) and keeps them in the browser, so the next visit doesn't.
4. **Speed**, about 4 minutes: each way the browser can run the models gets a minute of one check a second, with the tab in front. They just sit at the desk like normal.
5. **In the background**, about 11 minutes, if they have the time: press Start, then follow the steps on the page (tab in front for a minute, another tab for 6 minutes, minimized for 2, then **Pop out** and another app for 2), then **Stop**. Six minutes on another tab is on purpose: Chrome slows hidden pages down harder after 5.
6. **Copy**, and send it to you. The results box fills in as it goes, so they can copy after the speed part if they're out of time.

If the camera's blocked, missing or busy in another app, the page says which and offers Start again. Clearing the site's data in Chrome removes the kept models.

### What the numbers mean

**Speed**, one line per way of running the models:

- **WebGPU** runs them on the graphics chip. **WASM, N threads** on N processor cores at once (that needs the page's special headers, so "isolated: yes" on the second line). **WASM, 1 thread** on one core: the slowest, but it works everywhere.
- **median / slowest**: how long one whole check took (grabbing the frame, YOLO on the whole frame, then with someone there the zoomed phone pass, the palm model and a hand model per palm), counted after 3 warm-up checks. **first scan** is the very first one, with WebGPU's setup in it.
- **late N of 60**: checks that started over 1.25 s after the one before. A check that takes longer than a second pushes the next one back.
- **no frame**: checks where the camera hadn't sent a new picture. The very first check is often one (the camera's still waking up); more than that means the camera stalls.
- **person seen**: how often it saw someone at 0.5 or more. They sat there the whole time, so it should be close to 100%. If one way says much less than the others, that way computes something wrong; don't use it.
- **memory**: the page and its workers, from Chrome. The graphics chip's own memory isn't in it.

**Fast enough** means, for the best way on the list:

| | Good | Workable | Not yet |
| --- | --- | --- | --- |
| median | under 300 ms | 300 to 600 ms (fans, battery) | over 600 ms |
| slowest | under 1 s | | over 1 s more than once |
| late | 0 to 2 of 60 | | more than 3 |
| memory | under 300 MB | | over 1 GB |

For comparison, a recent Mac in headless Chrome came out at 103 ms (WebGPU), 133 ms (4 threads) and 328 ms (1 thread), 51 to 88 MB.

**In the background**, two copies run at once with the fastest way: one on a **page timer** (the plain way: a timer on the page) and one on a **worker timer** (the timer lives in a background worker). Each line is a stretch of time in one place, in order, so for someone who followed the steps that's: tab in front, other tab, tab in front, minimized, tab in front, popped out. ("Other tab" and "minimized" both show as *other tab or minimized*; Chrome can't tell them apart.)

- **gap median / longest**: time between checks. About 1.00 s is perfect. The tracker copes with up to about 2 s; at 30 s with no check it gives up and says "unknown".
- **late**: gaps over 1.25 s.
- **no frame** in a hidden stretch means Chrome stopped sending camera frames to a hidden page. That would sink background tracking whichever timer we pick.

What we're looking for: one of the two timers holding about 1 s everywhere, with no "no frame" in the hidden stretches. The page timer slowing down while hidden is expected (Chrome throttles hidden pages' timers); that's why the worker timer is there.

### If it isn't fast enough

In rough order of how cheap they are:

1. **Run the hand models less.** They run on every check that sees someone (the palm model, then a hand model per palm), but phones only need them when the zoomed pass found a phone, and the peace sign survives one missed check. Running them only then, or every other check, takes out most of a check.
2. **Check every 2 seconds.** The rules count checks, so the phone rule would need 3 of the last 5 to mean 10 s instead of 5. Still fine for a study tracker.
3. **Smaller models**: YOLO at 320x240, or the models quantized to int8 for WASM. Both mean re-measuring accuracy on real desk frames first, like step 1 did.
4. If only the background part fails: the real tracker uses whichever timer held up. If frames stop while hidden, the pop-out window (or a pinned tab in front) becomes part of the setup.

### How it works (for changing it)

- `GET /api/models/<name>` serves the four ONNX files in `models/` (signed in, read-only, cached for a year). Nothing else in that folder is reachable. A changed model needs a new file name, because browsers keep the old one.
- Every page gets `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (since the camera moved into the app, it runs from any page), which is what gives WASM its threads. Files under `/assets/` get them too, because a worker inside an isolated page only starts when its own script says so. An isolated page refuses anything from another site, which is fine: everything it loads comes off the Pi, so the Pi page's feeds, the voice clips and the seat pictures all still load.
- The browser runs the same pipeline as the Pi, ported to TypeScript in `web/src/lib/vision/`: `detector.ts`, `hands.ts`, `gestures.ts`, and `worker.ts` (the per-frame part of `focus/worker.py`), with `image.ts` standing in for the few OpenCV calls. Same constants, same steps. The face model isn't ported: the tracker only logs its turn and tilt, and nothing reads them. ONNX Runtime Web runs the models, from npm (pinned to one exact version, so the 29.5 MB WASM file in `dayanpi/static/assets/` only changes when we upgrade on purpose), and only the workers load it, never a page.
- **The port is checked against the Pi's code.** `.venv/bin/python -m dayanpi.vision.export_fixture` runs made-up model outputs, boxes and hands through the Python and saves what comes out to `web/src/lib/vision/python-fixture.json`; the TypeScript tests (`npm test`) run the same inputs and have to match. Change anything in `dayanpi/vision/` and `tests/test_vision_fixture.py` fails until you re-run the export, and then `npm test` tells you what the TypeScript side needs.
- Each way of running the models gets its own worker (ONNX Runtime fixes its thread count once it starts). Camera frames get to the workers through Chrome's `MediaStreamTrackProcessor`, and like the Pi, a frame is never scanned twice.

## The camera in the app (study room step 4, part 2, moved into the site)

A member's laptop camera feeds their own desk the same way the Pi's cameras feed yours. Their state, today's totals, the timeline, the to-do time, the calendar and the day pages all work exactly like yours, because the Pi runs their numbers through the same tracker. It used to be its own page, `/track`, that had to stay open in a tab; now it runs inside the site itself, and `/track` just goes to the Room. (`/track/test` is still the camera test.)

**Only numbers leave the laptop**, plus the seat's picture while Video is on. The video stays in the browser. Each check sends the Pi what the tracker reads from it: how sure it is there's a person, the best phone near a hand, the hand sign it saw (or none) and how long the check took. That's `POST /api/track/reading`, about once a second, for the sender's own desk only.

### Turning it on

**Turn on camera** shows for anyone whose desk is on the browser's camera, in three places: their own seat in the Room, the Desk's "No camera yet" line, and Settings → Camera. Clicking it is what asks Chrome for the camera, right there; nothing ever asks without a click the first time. While the models load the seat says **Starting…**, then the seat shows their own camera live (straight from the camera, so nothing extra goes to the Pi) with a quiet **Camera on** and **Turn off**. Showing the room your picture is Settings → Sharing → Video, separate from the camera.

While your desk is on this browser's camera, the Room's caption ends with a quieter "· keep your camera on to count your focus" (on a phone, on its own line). The seat leaves it out while another computer is already feeding the desk (the readings are coming in and this one's camera is off), so a phone looking at the Room doesn't nag. Settings → Camera always has it.

**Turn off** is the old Pause: the camera and the models stop, and the desk says paused ("Your camera is off" on the Desk, with Turn on camera) until the next reading.

### It keeps going, and comes back by itself

- **From page to page.** It lives in the frame every signed-in page shares, so it keeps running while you go between the Room, the Desk, Settings and someone's desk, and while the tab is behind other tabs or windows (the checks run on the worker's own timer, which part 1 showed holds one a second in a hidden tab).
- **Only closing every dayanpi tab stops it.** That's a browser rule: a page can't keep the camera once its last tab is gone. The laptop sleeping or Chrome quitting stops it too, and 30 s later the desk says "unknown".
- **Back on next time.** The browser remembers the camera was on (`localStorage`, `dayanpi.camera`). When the site opens again and Chrome still has the camera allowed for it, the camera starts without a click. If the permission's gone, Turn on camera shows again. Turn off forgets it.
- **One tab at a time.** With two dayanpi tabs open, only one runs the camera (Web Locks). The other's seat says **Camera on in another tab**. When that tab closes, the next one takes over, if the camera's still remembered.
- **When it can't start**, the seat and Settings → Camera say so with the old tracker page's words, short: Camera is blocked, No camera found, The camera is busy, This needs Chrome, or The tracker stopped, with **Try again** (none for Chrome). Settings adds what to do about it.
- A peace sign's clip still plays in a hidden tab: the stream closes while the tab's hidden, but each reading's answer carries the message too. It plays right away after a click on the page (Turn on camera counts); after a reload that started the camera by itself, the pill may show its play button the first time.

### Where a desk's checks come from

Settings → **Camera**: "This desk's Pi cameras" or "This browser's camera".

- Only your desk can pick the Pi's cameras. A member's is always the browser (the Pi radio is greyed out, and the route says 403 if they try anyway).
- Your desk starts on the Pi's cameras. Pick the browser and the Pi's worker stops scanning (no detector runs at all), Turn on camera shows up, and your desk takes the browser's readings instead, from any computer. Pick the Pi again and the browser's camera stops.
- Readings only count for a desk set to the browser. Your desk on the Pi gets a 409 ("this desk uses the Pi's cameras").
- The pick is saved in each desk's folder as `camera_source.json`, next to your room picture's pick (`{"source", "picture"}`, see [The seats' small pictures](#the-seats-small-pictures-study-room-step-7)).

### What the Pi does with a reading

- It turns the numbers into the same reading its own cameras make (a person and a phone at those confidences) and runs it through that desk's tracker. Same rules, same log lines, same to-do time. `tests/test_browser_camera.py` checks that a run of browser readings and the same run of Pi readings end in the same states, segments and totals.
- **The hand sign hold is the Pi's**, one per desk, so the page sends the sign it saw and the Pi decides when it fires (held 1 s, like yours).
- **Nothing coming in for 30 s means "unknown"**, like a stuck camera: once a second the Pi gives every browser desk that heard nothing for 1.5 s a check without a frame.
- **Turn off** tells the Pi (`POST /api/track/pause`). The desk goes to "unknown" right away (not after 30 s) and says paused until the next reading.
- **Every value is checked.** Person and phone must be 0 to 1, the time 0 to 60,000 ms, the sign one the Pi knows, the picture at most 44 KB of base64'd JPEG, and any other field is a 422. More than about one a second is a 429.

### Keeping it light

It runs for hours on someone's laptop, so it does as little as it can:

- **Nothing loads until the camera starts.** The models and ONNX Runtime only come with the worker, made when the camera turns on, never for someone whose camera is off, whose desk is on the Pi's cameras, or whose camera only sends the room picture.
- **WebGPU** when the laptop has it, otherwise WASM on 2 threads. One session per model, made once.
- **1280×720 for the picture, 640×480 at most for the checks.** The camera opens at 1280×720 (ideal) so the seat's picture is sharp, but each frame is shrunk on its way into the checks (`createImageBitmap`'s resize, 1.5 ms; drawing it whole took 3.2 ms and a 640×360 frame 1.7 ms), so the detector gets the same 640×480 letterbox as before. The picture is one more draw and one JPEG, only on checks that send one.
- **Nobody there:** once nobody's been seen for 10 s it checks every 3 s, and goes back to every second on the first check that sees someone.
- **Settled in:** once every check for a minute saw you with no phone and no sign, it checks every 2 s, and goes back to every second on the first check with a phone, a sign, or nobody. Not while your seat's picture goes along (Video on and at the desk), since the room would see the picture slow down. A phone still gets caught within a couple of seconds, and a held peace sign still counts: the Pi's hold survives the one quiet tick in between.
- **5 frames a second for the checks.** The checks read their own copy of the camera, capped at 5 fps (they take one frame a second at most, and every frame that copy carries goes to the worker). Your seat's live picture and smooth video keep the camera's own full rate.
- **Struggling:** if at least half the checks over a minute took over 600 ms or started late, or the battery is under 20% and unplugged, it checks every 2 s, and goes back after a good minute.
- Settings → Camera has the load line: time per check, memory, which way it runs the models, and why it's checking less often when it is.
- **The page itself.** The seats' lamps breathe (6 s working, 2.4 s on the phone), and that used to be the biggest cost of all: a breathing box-shadow made Chrome repaint every glowing seat 60 times a second, even with the camera off. Now each seat's resting glow is drawn once, and the extra glow of a deep breath sits on a layer of its own that only fades in and out, which the GPU does without repainting anything. The desk sign's and sign-in page's breathing dots and the Talk button's ring work the same way.

To see what a page costs, `npm run shots -- measure Room-camera-on /` (in web/) opens the real page on a fixture for a minute after a warm-up and prints the CPU seconds a minute for each kind of Chrome process, the page's main-thread work and the camera's readings (`--seconds`, `--width`, `--reduced-motion`). In a cloud session with no GPU (so the models run on WASM and drawing is done in software), Dec 7 2026:

| | before | after |
| --- | --- | --- |
| the Room, camera off (`measure Room /`) | renderer 56, GPU 28: 85 CPU s a minute | renderer 6, GPU 35: 42 |
| the Room, camera on (`measure Room-camera-on /`) | renderer 74, GPU 31: 107 | renderer 22, GPU 37: 62 |
| the Room with Reduce motion on | 4.5 | |

The GPU column there is software drawing, which a laptop's real GPU does for far less; the renderer column is what the page and the models cost the laptop's CPU.

### What it costs (measured)

Measured on a Mac (M2 Pro) in headless Chrome against the real app (on fake Pi stats), with Chrome's fake camera looping the three real desk frames from `focus_check/` (20 s working, 15 s away, 10 s on the phone), my desk on the browser's camera with Video on, and the Room open on the same page:

| | |
| --- | --- |
| time per check | 118 ms (median) with someone there at 640×360, 123 ms at 1280×720 (p90 128 vs 147 ms); 38–39 ms with nobody (just the one YOLO pass) at both sizes. That was before the grab used `createImageBitmap`, which takes 1.7 ms more off each 720p check; the rest of the gap is most likely Chrome decoding the fake camera's 720p MJPEG and drawing the live seat. The old 640×480 tracker: 110 ms on the same frames |
| models | ready 1.3–1.8 s after Turn on camera (WebGPU, from Cache Storage) |
| readings | one a second while someone's there (gaps: median 1.00 s, 9 in 10 under 1.03 s, the longest 3.1 s with nobody there), every one a 200 |
| memory | 50 MB at the start, 52 MB at minute 19 (stopped there), between 48 and 55 MB the whole time: no climb. The old `/track` alone: 52 MB at the start, 45 MB after 30 minutes |
| pictures | 640×360, 21 KB served, 28 KB as base64 in a reading; the biggest reading 28.5 KB, well under the 64 KB cap |

Headless Chrome counts every tab as in front, so this proves nothing about a hidden tab; part 1's real Chrome run (the worker's timer held 1.00 s hidden, minimized and popped out) is the evidence for that.

### How it works (for changing it)

- Browser: `web/src/components/track/cameraTracker.ts` (`CameraTracker`: the click, the lock, the remembered pick, the permission check, the worker and its battery and memory) and `web/src/hooks/useCamera.ts`, which `components/frame/Frame.tsx` calls once, so every page gets the same camera through `useFrame()`. `findCameraMode` there turns the stream's `camera_source` and `picture_source` into what the camera does: track, picture only, or nothing; a new mode stops the camera and brings it back in the new one if it was on. `CameraControl.tsx` is the one control the seat, the Desk and Settings show. The worker is `tracker.worker.ts`, sharing the frame reader and the model sessions with the camera test's worker through `workerKit.ts`. The pace rules are `web/src/lib/trackPace.ts`, the messages and the load line `web/src/lib/track.ts`.
- Pi: `dayanpi/focus/browser_camera.py` (the rate limit, the pause, the desk's own sign hold, and the ticks), `dayanpi/focus/camera_source.py` (the saved picks), `dayanpi/focus/pictures.py` (the picture's size and checks), and the routes in `app.py`: `POST /api/track/reading`, `POST /api/track/pause` and `POST /api/track/source`, all in `MEMBER_WRITES`, plus the owner's `POST /api/track/picture`. `find_camera_source` and `find_picture_source` say where a desk's checks and picture come from.
