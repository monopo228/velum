<p align="center"><img src="branding/velum.svg" width="96" alt="Velum browser logo"></p>
<h1 align="center">Velum: an open source Chromium browser for Windows, an alternative to Yandex Browser</h1>
<p align="center">Tiles, translation, reading aloud, floating video and a document viewer.<br>No account, ads or telemetry of its own. Free.</p>
<p align="center"><a href="https://github.com/monopo228/velum/releases/latest"><b>Download Velum for Windows 10 and 11</b></a> · <a href="https://monopo228.github.io/velum/en/">Site</a> · <a href="README.md">Русский</a></p>

![The start page of Velum with large tiles](docs/start.png)

> **An early version** of a small hobby project. Please [report problems](https://github.com/monopo228/velum/issues).

The interface is in English, German, Spanish and Russian. The pictures show the Russian one.

## What it does
- **Answers in the context menu.** Select a price, a size, a time, a sum or an address, and the menu shows it in your currency, units and time zone, or on a map.
- **Translation** of pages, selected text, single words with Shift, subtitles and text in pictures.
- **Reading aloud** with a natural voice that runs on your computer.
- **Floating video** when you leave the tab, and downloads of video, audio and pictures, whole or a part.
- **Documents in a tab:** PDF, Word, Excel, PowerPoint and more, without sending them to a cloud.
- **Moving in** from Yandex Browser, Chrome, Edge, Opera, Brave and Vivaldi: bookmarks, history and tiles.
- **Encrypted sync** through your own cloud folder or WebDAV.
- **uBlock Origin Lite** is included. Extensions come from the Chrome Web Store.

![Currency, unit and time conversion in the context menu](docs/shots/menu.png)
![Translation of a page and of one word](docs/shots/translate.png)
![Video download and floating video](docs/shots/video.png)

## Privacy
Velum has no servers, accounts, ads or statistics of its own. Text that you translate goes to the chosen service, Google by default. Currency rates are downloaded as a whole table, only when the menu is opened on an amount. Updates come from GitHub and their signature is checked. Some security features of Chromium talk to servers of Google.

## Installation
Download `Velum-…-Setup.exe` from the [latest release](https://github.com/monopo228/velum/releases/latest). No administrator rights are needed. Windows may warn about an unknown publisher, because the program has no paid signature yet.

Publisher: North Bačka Software.

## Not there yet
Sign-in with Google for sync, full quality on Netflix and similar services (this needs a Widevine licence), versions for macOS, Linux and phones.

## For developers
This repository has the changes to Chromium, not Chromium itself. Start with [ARCHITECTURE.md](ARCHITECTURE.md) and [BUILD.md](BUILD.md) (in Russian). Licence: [BSD 3-Clause](LICENSE); bundled programs keep their own, see the table in the [Russian page](README.md#лицензии).

Video in the pictures: [Big Buck Bunny](https://peach.blender.org), © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

Velum is not affiliated with or endorsed by Google or Yandex. Names and trademarks belong to their owners.
