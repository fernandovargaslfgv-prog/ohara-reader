# Ohara Reader

An Android client for [Suwayomi Server](https://github.com/Suwayomi/Suwayomi-Server). You bring your own server: the app ships with no content, sources or extensions.

**[Download the latest APK](https://github.com/fernandovargaslfgv-prog/ohara-reader/releases/latest)**

## Features

- Library, categories, history and a configurable reader.
- Search across all your sources, and move a title to another source keeping your progress.
- Background downloads, paced to avoid being throttled, with a Wi-Fi only option.
- Offline reading with progress sync when you are back online.
- New chapter notifications, roughly every 6 hours.
- Dark, light, automatic and AMOLED themes.
- Adult sources hidden unless you turn them on.

## Requirements

- Android 7.0 or later on an ARM64 device.
- A running Suwayomi Server that your phone can reach. See the [Suwayomi installation guide](https://github.com/Suwayomi/Suwayomi-Server#readme).

## Install

1. On your phone, download `ohara-reader-vX.Y.Z.apk` from [Releases](https://github.com/fernandovargaslfgv-prog/ohara-reader/releases/latest).
2. Open the file. If Android asks, allow your browser or file manager to install unknown apps.
3. Open Ohara Reader.

To update, install the newer APK over the current one. Your settings and downloads are kept.

## First setup

The app starts in Spanish. To switch, open **Ajustes (gear icon) → Idioma → English**. Some screens are not translated yet and still show Spanish text.

1. Open **Settings → Server** and add your server.
2. Enter its address, for example `http://192.168.1.10:4567` on your home network or `https://suwayomi.example.com` from outside.
3. Enter your Suwayomi username and password, or leave both empty if your server has no authentication.

If your server is reachable from the internet, use `https` and a long password. Over plain `http`, your data travels unencrypted.

## Using the app

| To do this | Go here |
|---|---|
| Add sources | **Settings → Sources and extensions** (add a repository, then install extensions) |
| Browse one source | **Explore** |
| Search every source | **Explore → Buscar en todas las fuentes** (Search all sources) |
| Save a title | Open it and tap **Biblioteca** (Library) |
| Download several chapters | Open a title and choose **Download multiple chapters** |
| Change source | Open a title in your library and tap **Switch source** |
| Read downloads offline | **Downloads** |
| Get new chapter alerts | **Settings → Library and updates → Notify me about new chapters** |
| Show adult sources | **Settings → Privacy and security** |

## Troubleshooting

**It does not connect.** Open the same address in your phone's browser. If it does not load there, check that the server is running, the port is open and you are on the right network.

**A source returns errors.** Sources are third-party extensions and can break or block requests. Update the extension, wait a while, or switch the title to another source.

**Downloads are slow.** This is intentional: chapters download in groups of five with pauses, and slower after errors, so sources are less likely to block you. Closing the app from recent apps stops the queue; it resumes when you open it again.

**No notifications.** Allow notifications for the app, then tap **Check now** next to the alerts switch. Alerts need your server to check for updates: in Suwayomi, make sure automatic library updates are on, and note that its exclusion options can skip titles with unread or not-started chapters. Alerts are not supported with basic authentication. Battery saving can delay them.

## Build from source

See [docs/ANDROID_BUILD.md](docs/ANDROID_BUILD.md) (in Spanish).

## Disclaimer

Independent project, not affiliated with Suwayomi or with the owners of any work or source. You are responsible for the content you add to your server and for respecting copyright.

## License

[Mozilla Public License 2.0](LICENSE).
