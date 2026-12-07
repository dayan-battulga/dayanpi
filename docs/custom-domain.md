# Your own domain (Cloudflare Tunnel)

Right now friends reach the site at `https://dayoon.tail279594.ts.net` through Tailscale Funnel. This guide puts it on a domain you own instead, like `dayanpi.com`, through a Cloudflare Tunnel. Your own devices keep coming in through Tailscale, which is still the only way to the full camera feeds.

How it works: a small program on the Pi, `cloudflared`, dials out to Cloudflare and keeps that connection open. When someone opens your domain, Cloudflare sends the request down that connection to the app on `127.0.0.1:8000`. Nothing on your router changes, no ports get opened and your home address stays private. (Funnel can't do this part: it only serves `*.ts.net` names.)

Everything here is clicks in Cloudflare's dashboard plus a few commands on the Pi. The app itself needs nothing new.

## Before you start

- **The camera lock has to be on.** `journalctl -u dayanpi -b --no-pager | grep -i tailscale` should say `camera locked to Tailscale login you@github`. If it doesn't, set it first ([Camera lock](MANUAL.md#camera-lock)).
- **Pull the latest code.** The app only believes Tailscale's "this is Dayan's device" header on the `.ts.net` address now. That matters because the tunnel passes along whatever headers a visitor sends, so on your domain anyone could send that header. With this update it means nothing there: the camera feeds stay Tailscale-only, and sign-ins on your domain wait and get counted like any stranger's.

```bash
cd ~/Desktop/site-page/dayanpi && git pull && sudo systemctl restart dayanpi
```

## 1. Buy the domain

The easy way is Cloudflare's own registrar: search for a name at https://domains.cloudflare.com, pay, and it's already set up on Cloudflare. They sell at cost (no markup), and it renews every year.

Already bought one somewhere else? In the Cloudflare dashboard, pick **Add a domain**, type it in, choose the **Free** plan, and Cloudflare shows you two nameservers. Put those in at the place you bought it (usually under "Nameservers" or "DNS"), then wait until Cloudflare marks the domain **Active**. That can take a few minutes or most of a day.

## 2. Make the tunnel

In the Cloudflare dashboard go to **Networking → Tunnels** (on older dashboards it's **Zero Trust → Networks → Tunnels**).

1. **Create Tunnel**, name it `dayanpi`, then **Create Tunnel** again.
2. Under the setup step, pick **Debian** and **arm64** (that's the Pi 5).
3. It shows a few commands: add Cloudflare's package repository, install `cloudflared`, and then `sudo cloudflared service install <a long token>`. SSH into the Pi and run them, in that order.

That token is the key to your tunnel. Don't paste it into chats, don't commit it, and if it ever leaks, delete the tunnel and make a new one.

Check it's running:

```bash
systemctl status cloudflared --no-pager     # active (running)
```

Back in the dashboard the tunnel should say **Healthy**. `cloudflared` runs as its own systemd service, so it comes back after reboots by itself.

## 3. Point your domain at the app

Open the tunnel, then under **Routes** pick **Add route → Published application**:

- **Hostname:** leave the subdomain empty for the bare domain (`dayanpi.com`), or type one (`study` for `study.dayanpi.com`), and pick your domain.
- **Service URL:** `http://127.0.0.1:8000`

Two traps:

- **Use `127.0.0.1`, not `localhost`.** `localhost` can mean the IPv6 address first, and the app only listens on `127.0.0.1`, so you'd get 502 errors.
- **Leave the route's extra HTTP settings alone**, especially **HTTP Host Header**. The app uses the name in the address bar to tell your domain from your Tailscale address, and talking in the room checks it too. Overriding it to your `.ts.net` name would make your domain look like Tailscale to the app.

Save, and the domain starts answering within a minute.

## 4. Turn off Cloudflare's page extras

The site loads nothing from the internet, and the camera's in-browser models only run on a page that's "isolated" (it refuses anything from another site). A few Cloudflare features add their own scripts to pages, which at best does nothing and at worst breaks the camera. For your domain, check these (use the dashboard's search box if they've moved):

| Setting | Set it to | Why |
| --- | --- | --- |
| **Rocket Loader** | Off | It rewrites how the page's scripts load |
| **Email Address Obfuscation** | Off | It adds a script to pages |
| **Web Analytics** (automatic setup / RUM) | Off for this domain | It adds a tracking script |
| **Bot Fight Mode** | Off | It can challenge the live stream and the Mac helper, which can't answer a challenge |
| **Always Use HTTPS** | On | Sign-ins need https |

Leave caching at the defaults and don't add a "Cache Everything" rule. The app's own files under `/assets/` get cached, which is fine since their names change with every build, and everything personal is either marked "don't store" or isn't cached by default.

You don't need **Cloudflare Access** (Cloudflare's own login wall). The site has its own sign-in, and Access would get in the way of invite links.

## 5. Check it's safe

On your phone, switch off **Tailscale and Wi-Fi**, then open your domain:

- You land on the front page, and nothing about anyone shows until you sign in.
- Sign in as you. The room and your desk work, and talking connects.
- Open the Pi page: the cameras say **Only on your own devices**, with no Peek.
- Switch Tailscale back on and open the `.ts.net` address: Peek shows the camera there.

## Living with two addresses

- **You sign in once on each.** To your browser, your domain and the `.ts.net` address are two different sites, each with its own sign-in.
- **Make invites while you're on your domain.** An invite link uses whatever address you made it on, so one made on the `.ts.net` address only works for people on your tailnet (or while Funnel is on).
- **The Mac helper** can keep using the Tailscale address.
- **Funnel can go.** Once friends use your domain you don't need Funnel any more. Switch back to plain Serve, which keeps your own devices working:

```bash
sudo tailscale funnel reset
sudo tailscale serve --bg 8000
tailscale serve status
```

## What Cloudflare sees

Funnel passes encrypted traffic straight through to the Pi. A Cloudflare Tunnel doesn't: Cloudflare opens the https for your domain, so the pages, to-dos, seat pictures and room talking pass through Cloudflare's servers on their way (encrypted again inside the tunnel). That's how every site on Cloudflare works, but it's fair to mention to your friends. Smooth video doesn't go through it: that's direct between browsers. The full camera feeds never do either, since they only answer on Tailscale.

## Turning it off

```bash
sudo systemctl disable --now cloudflared
```

Your domain stops answering right away. To get rid of it for good, delete the tunnel in the dashboard too. Turn Funnel back on first if friends still need a way in ([Funnel](MANUAL.md#funnel-the-public-internet)).

## Troubleshooting

| What you see | What it usually is |
| --- | --- |
| Cloudflare error 1033 | `cloudflared` isn't running on the Pi: `sudo systemctl restart cloudflared`, then `journalctl -u cloudflared -n 50 --no-pager` |
| 502 Bad Gateway | The app isn't running (`systemctl status dayanpi`), or the Service URL says `localhost` or `https` instead of `http://127.0.0.1:8000` |
| Signed in, but talking never connects | **WebSockets** got switched off for the domain (Cloudflare's **Network** settings, on by default), or the route's HTTP Host Header was changed |
| The camera on someone's laptop says the page can't run it | One of the page extras in step 4 is on |
| The domain says it doesn't exist | Cloudflare doesn't have the domain **Active** yet, or the route's hostname is misspelled |
