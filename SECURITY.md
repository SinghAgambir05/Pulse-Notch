# Security

## Reporting a problem

Please report security problems privately through GitHub: **Security > Report a vulnerability** on
this repository. Don't open a public issue for them. You'll get a reply within a week.

## What PulseNotch can do on your PC

PulseNotch is easier to trust when you know exactly what it touches:

| Feature | What it does | Network |
|---|---|---|
| Island, media, widgets | Reads now-playing info and Windows notifications | None |
| Alerts from apps and AI agents | Listens on `127.0.0.1` only, needs the token in `%AppData%\PulseNotch\api.json`, refuses requests from web pages | Local only |
| Send to phone / phone as trackpad | Opt-in, temporary (minutes), only on networks Windows marks Private, only devices on the same subnet, random 96-bit link, one phone per trackpad session | Your Wi-Fi only |
| Game FPS strip | Reads DirectX present events (needs administrator) | None |
| CPU temperature | Uses LibreHardwareMonitor; installs the signed PawnIO driver only when you click Set up | Downloads PawnIO via winget |
| Lyrics | Looks up lyrics for the current song | lrclib.net |
| Weather, air quality, currency widgets | Fetch forecasts and exchange rates for the place you enter | open-meteo.com, frankfurter.app |

PulseNotch never sends your data anywhere else, has no analytics and no accounts.

Your notes, to-dos, reminders and pinned clipboard items are stored in `%AppData%\PulseNotch`
encrypted with Windows DPAPI for your account, so a copied disk, a backup or another user on the PC
can't read them. Clipboard items that password managers mark as private are never kept. The alert
API token changes every time PulseNotch starts. Logs record errors only, never clipboard, notification
or message content.

## Running as administrator

PulseNotch works as a normal user. Running it as administrator only adds the FPS counter. When it
does run as administrator:

- Links, files and apps it opens are handed to Windows Explorer, so they start with your normal
  rights, not administrator rights.
- Alerts from other programs can open documents, folders and web pages, never programs or scripts.
- "Start with Windows" uses an administrator task only when PulseNotch is installed in
  `C:\Program Files\PulseNotch`, where only administrators can replace the exe. From any other
  folder the task runs with normal rights.

## Releases

Official builds come from GitHub Actions on this repository. The Microsoft Store build is signed by
Microsoft.
