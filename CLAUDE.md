# dayanpi: notes for Claude Code

## What this repo is
A FastAPI dashboard for my Raspberry Pi 5: a focus tracker (the webcam at my desk says whether I'm working, on my phone or away), a study room my friends sit in with me, and the Pi's own stats and cameras. This file is the rules, the traps and a map. What each feature does is in docs/, and how it's built is in the code. If anything here disagrees with the code or the docs, trust those and tell me.

## Where things are
- All the Python lives in one package, dayanpi/, split by what it talks to: app.py (FastAPI: every route, the session middleware, the streams), paths.py, hardware/ (camera, collector, voice, llm), vision/ (detector, hands, gestures, export_fixture), focus/ (the tracker, the worker, and everything one person's desk holds), auth/ (accounts.py: the SQLite store, no FastAPI in it; routes.py: the account routes and the viewer checks), utils/ (threads, files, limits), static/ (the dashboard's build output). Import with the full path (`from dayanpi.focus.tracker import FocusTracker`), never a bare module name.
- Outside the package: web/ (the dashboard's source), design/ (SPEC.md, mockups/, fixtures/), models/ (ONNX files), tests/, mac_helper/, deploy/ (dayanpi.service, dayanpi.env.example with every setting), docs/, and the gitignored data/ and focus_check/ written on the Pi. pyproject.toml sets pytest's testpaths and pythonpath, so plain `pytest` from the repo root works.
- A new module goes in the package folder that matches what it talks to; a new thing you run by hand gets a main() and runs with `.venv/bin/python -m dayanpi.<module>` from the repo root, like dayanpi.focus.check and dayanpi.focus.stats. Nothing that imports the package goes at the repo root.
- Data on the Pi: data/accounts.db (users, sessions, invites, reset links, Mac tokens), data/rooms.json (the four rooms' names), and one desk per account in data/users/<username>/ (focus_log/, days/, todos.json, queue.json and one small JSON file per setting, each a utils/files.JsonSetting). DAYANPI_DATA_DIR moves data/.
- Read about a feature before changing it:
  - docs/MANUAL.md: setup, running, accounts, the routes table, Tailscale, Funnel, the security checklist.
  - docs/focus-tracker.md: the tracker's rules, the pages, the room and sharing, talking, smooth video, both cameras, to-dos, the notepad, the focus queue, apps, the calendar, hand signs and the camera in the app. It's written for using the site, and says how a thing is built where that matters (the sharing gate, the camera in the app, each feature's routes and files).
  - docs/pi-camera.md, docs/voice.md, docs/custom-domain.md, mac_helper/README.md, and design/SPEC.md for how the pages are built and how they move.

## How it runs
- Code gets pushed to main, either by you from a cloud session or by me from my Mac. I pull on the Pi at ~/Desktop/site-page/dayanpi and run `sudo systemctl restart dayanpi`.
- uvicorn serves `dayanpi.app:app` on 127.0.0.1:8000 under systemd (deploy/dayanpi.service, runs as user dayoon; a change to that file needs `sudo cp deploy/dayanpi.service /etc/systemd/system/` and `sudo systemctl daemon-reload` on the Pi). Tailscale Serve/Funnel exposes it at https://dayoon.tail279594.ts.net, and a Cloudflare Tunnel can put it on my own domain too (docs/custom-domain.md).
- Startup fails if DAYANPI_USER or DAYANPI_PASSWORD is missing (they only make the owner when accounts.db has no users). A missing camera doesn't stop startup: the capture loop keeps retrying.
- You run in a cloud session or on my Mac, never on the Pi. You can't reach the Pi, its GPIO, or its camera. When something needs the Pi, give me the exact commands and I'll run them.

## Rules that must hold
Who can reach what:
- Every HTTP route sits behind the session middleware in app.py. The public paths are short lists matched exactly (PUBLIC_WRITES and the public GETs). A new page route needs its line on app.page and a row in tests/test_app.py's ACCESS.
- Default deny for members: a member's write is a 403 unless "METHOD /path" fullmatches app.MEMBER_WRITES, and owner-only reads are app.OWNER_READS. So a new write route is owner-only until someone adds it there. Handlers still check "own" (someone else's token is a 404).
- Every desk route answers for the viewer's own desk (find_desk). Anything about another person goes through focus/sharing.py's share_parts with its own NEEDS line: it is the only gate, and no route hands out anyone else's whole desk.
- Nothing public names anyone ("the owner", never my name), except a working invite's check, which says who invited you.
- The middleware doesn't run for WebSockets: app.WebSocketGate closes every handshake except /api/talk, whose route checks the session and the origin itself. Don't add other WebSocket routes.
- Mac tokens (Bearer) only count under /api/mac/; a Bearer header anywhere else is a 401, and a token never opens /video.
- Only my desk (the owner's) can have the Pi's cameras and the Pi's speaker. Everyone else's desk is fed by their own browser.

Requests:
- Writes must be JSON: any write whose Content-Type isn't exactly application/json gets a 415 before auth. That's the CSRF guard, so the page sends "{}" when there's nothing to send.
- A write over app.MAX_BODY_BYTES (64 KB), chunked, or with no Content-Length gets a 413, so a bigger write or an upload route needs that cap raised.
- app.refuse_invalid_request replaces FastAPI's 422 with where and what was wrong, never the value sent (the default echoes a password back). Keep it for every new model.
- Limits are per account or per kind of caller, never per IP: behind Tailscale every request comes from 127.0.0.1. They're in memory, through utils/limits.py.

Secrets and sign-in:
- Never log a password, session, invite code, reset code or token. Codes only ever sit in the /join/<code> and /reset/<code> paths and in request bodies, and app.py's access-log filter rewrites those paths.
- Passwords are scrypt; sessions, invite codes, reset codes and tokens are random and stored only as sha256. Every scrypt goes through routes.run_scrypt_work on its own small pool, never the event loop.
- A wrong sign-in is the same 401, and a wait the same 429, for every name, known or not. The lockout forgets names only by time: never evict names because others came in, or a flood of new names resets a wait.
- accounts.py uses one SQLite connection behind one lock, and things that must happen together (using an invite and making the user, a reset and deleting sessions) happen in one transaction.

Cameras and privacy:
- hardware/camera.py is the only thing that may open the camera. Inside the app, read frames from app.stream (and app.side_stream).
- /video and /video/side answer only the owner's session on my own Tailscale devices: the Tailscale-User-Login header exactly equal to DAYANPI_TAILSCALE_LOGIN, and a Host ending in .ts.net. Anything else is a 404. A request straight to 127.0.0.1:8000 can carry any header, which is only safe because uvicorn binds 127.0.0.1: never bind it to 0.0.0.0, and never set the Cloudflare tunnel route's HTTP Host Header override. tests/test_app.py's BASE_URL is a .ts.net name for this reason.
- Never save video or frames on the Pi, except the detector check's snapshots in focus_check/. The log holds state changes and numbers only. A seat's small picture lives in memory, and talk audio is never decoded, kept or logged.
- The Mac helper sends an app name and a browser tab's host name, never a full URL, path, query or title, and only from a window it can confirm isn't private (its scripts fail closed).
- The voice never logs a phrase's words, only its length.
- A browser's picture is checked from its JPEG header (pictures.read_jpeg_size) before cv2 decodes anything.

Outside calls:
- No calls to outside services. The page loads nothing from the internet (tests/test_app.py checks every linked file is a local /assets/ file). hardware/llm.py only talks to Ollama on 127.0.0.1:11434. The Pi's one outside call is Cloudflare's TURN credentials, and only with smooth video on and both keys set. Tests use fake servers on 127.0.0.1, never the network.

Data:
- A removed account's folder moves to data/users/removed/, never deleted. A day's page is never written over. An unreadable todos.json is moved aside, never saved over.
- Old logs have lines and fields from things that are gone (snack, block, turn, tilt). Readers skip what they don't know, and a torn line is skipped, not fatal.

## Focus tracker
- The pieces: vision/detector.py (YOLO26 nano through cv2.dnn: people in the whole frame, phones in a zoomed pass around the main person, mice for the mouse veto), vision/hands.py and gestures.py (the hand models and the peace sign), focus/worker.py (the thread that scans a frame from each camera about once a second), focus/tracker.py (the state machine, the log, and the rules as constants at its top), focus/browser_camera.py (a desk fed by a browser), focus/desks.py (everything one account has).
- Every time-based rule takes `now` from the caller; tests drive it with fake clocks. A frozen camera means "no frame", never a re-scan of a stale picture.
- Three things are written twice and must change together: PHONE_MIN (focus/tracker.py and web/src/lib/track.ts), the seat picture's size and quality (focus/pictures.py and web/src/lib/track.ts), and SITE_PATTERN (app.py and the Mac helper, so the Pi never 422s a site the helper sends).
- The Pi's clock can be hours off at boot, so the worker and the day-page writer wait for the clock sync before they start.
- The browser runs the same pipeline, ported in web/src/lib/vision/ and checked against python-fixture.json. Change dayanpi/vision/ and you re-export (`.venv/bin/python -m dayanpi.vision.export_fixture`), then make `npm test` pass. A changed model needs a new file name, because browsers keep the old one for a year.
- Frame sizes differ by camera (the webcam is 640x480, the Pi camera 768x432), so nothing downstream may assume 640x480. Everything goes by front vs side, never by USB vs Pi camera.
- A new hand sign is a HAND_SIGNS line, a HOLD_SECONDS entry and a SIGN_ACTIONS line, plus its own toast or pill if the page should show it.
- hardware/voice.py speaks through ALSA aplay, because a systemd system service can't reach the desktop's PipeWire. A voice that can't run logs one error and stays off.
- app.py calls logging.basicConfig(INFO) at import, because uvicorn only configures its own loggers.
- Standalone tools like dayanpi.focus.check need `sudo systemctl stop dayanpi` first, since the service owns the camera.

## Dashboard (web/)
- React + TypeScript + Vite, one plain stylesheet (src/styles/dashboard.css, class-based, no Tailwind or shadcn), Radix, Motion, Lucide icons, Geist from @fontsource-variable. `npm run build` type-checks and writes dayanpi/static/. That folder is build output: never edit it by hand, and commit it with every web/ change so the Pi never needs Node. The lockfile is committed; use `npm ci`.
- `npm run dev` proxies /api and /video to the Pi at DAYANPI_URL from web/.env.local. Sign in on the dev page in Chrome (Safari drops the Pi's Secure cookie on http://localhost).
- Layout: src/App.tsx has the routes. components/frame/Frame.tsx is the layout route for the signed-in pages: the one stream, who's signed in, the clock, the camera, ⌘K, the toaster. Pages read all of it through useFrame(), never their own useSnapshot or useMe. The sign-in pages and /sign sit outside it. Then components/<area>/, hooks/, lib/ (helpers; http.ts's request() and fetchJson() for every call) and ui/ (our dialog, command palette, switch and toaster).
- Tests: Vitest and React Testing Library next to the code (`npm test`), plus pytest tests/test_app.py for the built page. Anything inside the frame is tested through <App/> in a MemoryRouter with test/fakeStream.ts's FakeEventSource; lazy pages need findBy.
- The code rules apply in TypeScript too: noun-first components, verb-first functions, one return per function, objects instead of tuples from hooks.

Traps:
- main.tsx wraps everything in <LazyMotion strict>, so use `m.div`, never `motion.div` (it throws).
- A change you make shows at once as a guess and is then held against a late snapshot: use hooks/useHeldReply for it, like the Mac switch, sharing and to-dos do.
- Dragging rows goes through hooks/useDragOrder and shared/DragItem (Motion's Reorder). Never drag with setPointerCapture on something inside a row, or hit-test rows while they're moving. Rows of a list that reorders must not keep a CSS animation: a moved node replays it.
- An infinite animation must be opacity or transform only, never box-shadow or anything else that repaints (a breathing box-shadow cost the Room about a core). `npm run shots -- measure <Fixture> <route>` prints what a page costs.
- Sonner appends its own stylesheet after ours at runtime, so every .toast rule repeats a class to outrank it. It also replays every toast that was never dismissed to the next Toaster, so tests call toast.dismiss() after each test.
- NumberFlow pads itself 0.25em above and below, so dashboard.css gives it margin-block: -0.25em. Under Vitest it never defines its element: an ungrouped NumberFlow whose value changes throws there (a NumberFlowGroup doesn't), and tests read numbers from our aria-label or sr-only text.
- With reduced motion, Motion skips an `initial` transform but snaps to an `exit` one, so a dialog's exit is opacity only then. dashboard.css's reduced-motion block doesn't reach ::view-transition pseudo-elements, so they have their own rule.
- The ⌘K palette runs a pick only once it has closed, because Radix's focus trap would pull the focus back out of where the command put it.
- Every response carries COOP same-origin and COEP require-corp, because the camera's worker threads need an isolated page. Everything the page loads has to come off the Pi. onnxruntime-web is pinned to an exact version and only the worker chunk imports it.
- Only a click asks for the camera or the microphone. localStorage goes through lib/storage (it can throw). lib/navigation's loadPage is the one full page load, and tests mock it.
- index.html sets data-theme before the first paint. The theme has three picks (System, the default, follows the device live).
- dashboard.css starts with a small reset inside @layer reset, so any rule in the file beats it. That layer already gives border 0, padding 0, margin 0, transparent buttons and fields, and --muted placeholders, so a rule only says one of those when it's undoing another rule of ours. A few looks are one selector list that a new class joins: the round initial, a dropdown menu's row, and a state's color (--lamp from data-state). --page-width is 1180 px plus 32 px sides, because the mockups are content-box and the stylesheet is border-box.

## Design (design/)
- The mockups in design/mockups are how every page looks. `npm run mockups` (in web/) opens them at http://localhost:4400.
- design/SPEC.md says how to build them and how they move. For looks the mockup wins; for behavior and motion SPEC.md wins.
- A page change isn't done until `npm run shots -- compare <Mockup> <route>` (and again with `--phone`) looks right in both themes and at phone width, and you've opened every image. The images land in design/shots/ (gitignored). web/scripts/shoot.mjs drives my installed Chrome through playwright-core, so never run `playwright install`. Its header lists the options, and each fixture's `about` says how to shoot it.
- The fixtures in design/fixtures follow the API: an API change updates them in the same commit. Most are a few lines over another one ("$base": "Desk"; SPEC.md's fixture table), so an API change mostly touches the bases: Desk, Room, RoomV2, Settings, Pi, SideRail, FocusQ, Sign and Room-camera.
- Where the page differs from the mockups on purpose: /pi shows one camera tile at a time; the join page has no "who's studying" row; the room has no invite (it's in Settings); the notepad's top line is just "Only you see this"; the focus queue has progress pips and an Edit queue button while it runs; the theme button shows your pick (a monitor for System).

## Gone on purpose
The rover (`git log --grep="Remove the rover"` finds the commit, and `git revert` on it restores everything), the camera test page at /track/test, the face pass, the notepad's priority filter, seat hiding, snacks and work blocks, the pose model, arm gestures and the LED sign, Basic Auth, slowapi, Tailwind and shadcn. `git log` finds each one; don't bring one back unless I ask.

## Python packages on the Pi
picamera2 comes from apt, and the venv sees it through system site packages: docs/MANUAL.md creates it with `python3 -m venv --system-site-packages .venv`. Don't add it to requirements.txt. For Mac tests, requirements-dev.txt pulls in requirements.txt plus pytest and httpx. websockets is in requirements.txt because uvicorn needs it for /api/talk.

## Ground rules
- You can commit and push to main. One commit per step, with a message that says what changed, and only after the tests for what changed pass. Finish with the list of changed files.
- One step at a time. Stop when a step is done and wait for me.
- No calls to outside services or endpoints unless I explicitly say so for that run.
- Code style for new code: noun-first class names, verb-first function names, one return per function, no tuple returns, repeated code goes in a utils module, descriptive names for returned values, comments only for real traps. The existing code (app.py, hardware/camera.py, hardware/collector.py) doesn't all follow these; don't refactor it to match unless I ask.
- Finish every step with the tests you ran (only the ones covering what changed) and their results, plus the exact commands for me to test it on the Pi.
- Write docs (like docs/MANUAL.md) in plain, casual language.
- This file stays short: a rule, a trap or a pointer. How a feature works goes in docs/ or in the code's own comments, not here.
