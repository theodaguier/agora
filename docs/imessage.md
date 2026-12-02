# iMessage

Colleagues write to their assistant from Messages on their iPhone, and its replies come back in the same thread. Agora does all the work (`apps/api/src/imessage.ts`). A Mac that stays on only relays messages: it has Messages signed in to the organization's Apple ID and runs [BlueBubbles Server](https://bluebubbles.app).

```
iPhone ──iMessage──▶ Mac (Messages + BlueBubbles Server)
                        │  POST https://<domain>/api/imessage/<IMESSAGE_WEBHOOK_SECRET>
                        ▼
                      Agora API ── direct chat « iMessage » with the person's assistant ── bot turn
                        │  POST <IMESSAGE_BRIDGE_URL>/api/v1/message/text (over Tailscale)
                        ▼
                      Mac ──iMessage──▶ iPhone
```

## How it behaves

- **Linking.** Under Settings › Mobile app › iMessage, a person gets a 6-character code that expires after 15 minutes. They send it to `IMESSAGE_ADDRESS` (the QR code opens Messages with the code already typed in). Whichever address sends the code is linked to that account. Agora keeps only a hash of the code.
- **Linking a colleague.** An admin opens Settings › Users › a member › iMessage › Share the link: a code valid 7 days, shown as a QR code to scan on the spot, a page to paste anywhere (`/imessage#to=…&code=…`, the address and code stay in the fragment and never reach a server), or an email to the member. A new code (theirs or an admin's) replaces the previous one.
- **Conversation.** Each person's messages go to their own direct chat with their assistant (the first bot they can use, as in the simple interface). That chat is titled « iMessage » in the app. Every bot message posted there goes back to their phone, and the app's push notification is skipped for it.
- **Replies are bubbles of plain text, images and files** (`apps/api/src/imessage-views.ts`). Markdown is removed. Lists, emails and places are written out (places with an Apple Maps link). Charts, key figures and tables are drawn as a PNG on the server (`imessage-images.ts`: satori and resvg, Geist) and sent as a photo. Images and videos the bot attached go as they are. Anything else (other files, code sessions, cards…), a list past 10 items, a table past 12 rows or 4 columns, or a text past 4000 characters gets a link to the conversation.
- **Answering from the phone.** A draft is written out, then « Réponds « oui » pour l'envoyer, ou dis-moi quoi changer »: « oui » confirms it as the app's button does, « non » drops it, any other reply asks the bot to revise it. A choice or a form is answered with the option's number (or its label, or free text); a form is asked one question at a time, its progress kept in a `setting` row, and the answers go back together as the app's form sends them.
- **Typing and read receipts.** With the bridge's Private API on (optional, see below), the person's message shows « Read » as soon as Agora gets it, and « … » stays on their phone until the reply arrives or the bot stops working. Without it, replies arrive the same, with no « … ».
- **Commands.** `/new` starts a fresh conversation.
- **Inbound files.** Photos and files up to 50 MB become attachments of the message.
- **Voice messages.** They are transcribed on the server before the bot reads them (Whisper « small », `apps/api/src/transcribe.ts`), about 15 s for half a minute of speech; the audio never leaves the server. The same goes for voice recorded in the app.
- **Limits.** Only one-to-one chats are handled: group chats are ignored. Each person can start up to 30 turns per hour. An address that isn't linked can try 5 codes per hour, and gets told how to link at most once a day.
- **Unlinking** (Settings) stops both directions. The chat stays in the app.

## Setting up the Mac

1. Sign in to Messages with the organization's Apple ID. Make sure **no other device** is signed in to that Apple ID's Messages: any such device would see every colleague's conversation with the bot.
2. System Settings: log in automatically, never sleep (`sudo pmset -a sleep 0 disksleep 0`), restart after a power failure.
3. Install BlueBubbles Server and give it Full Disk Access and Accessibility, and turn on **Start on login**. Set a strong server password (`IMESSAGE_BRIDGE_PASSWORD`). Replies are sent through AppleScript, which works without anything more.
   - *Optional: « … » and read receipts.* They need BlueBubbles' Private API, which needs SIP disabled. Follow BlueBubbles' Private API guide (on macOS 11+: disable library validation, then `csrutil disable` from Recovery, which needs someone at the Mac), then turn the Private API on in BlueBubbles. Agora checks for it on its own and goes back to plain replies if the helper stops working (after a macOS update, say). With SIP off, keep the Mac for this alone: no browsing, no other apps, FileVault on, macOS updates by hand.
4. Install Tailscale on the Mac and on the VPS. Take the Mac's Tailscale address and BlueBubbles' port: `IMESSAGE_BRIDGE_URL=http://100.x.y.z:1234`. Don't use BlueBubbles' own public proxies (ngrok, Cloudflare): the server shouldn't be reachable from the internet.
5. In BlueBubbles › API & Webhooks, add a webhook for **New Messages** to `https://<domain>/api/imessage/<IMESSAGE_WEBHOOK_SECRET>`.

## Setting up Agora

In `infra/.env`, then `docker compose up -d api`:

```
IMESSAGE_BRIDGE_URL=http://100.x.y.z:1234
IMESSAGE_BRIDGE_PASSWORD=…
IMESSAGE_WEBHOOK_SECRET=…        # openssl rand -hex 32 (at least 24 characters)
IMESSAGE_ADDRESS=contact@example.com
```

The API container has to reach the Mac's Tailscale address. From the host, check with `docker compose exec api wget -qO- "$IMESSAGE_BRIDGE_URL/api/v1/ping?password=…"`. The iMessage card only shows in Settings once all four variables are set.
