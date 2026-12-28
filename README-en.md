# Neko Game

**[中文](README.md)** | **English**

## 📝 Overview

**Neko Game** is a tailored gacha analysis and game management application designed to enhance your gaming experience. It features a modern, customizable user interface to help you record, analyze, and optimize your gaming activities. Built on **Electron**, the app integrates various useful functionalities such as gacha analysis for **Wuthering Waves, Genshin Impact, Honkai Star Rail, Zenless Zone Zero, and Silver Palace**, game time tracking, time trend visualization, and more.

> **Recommended Reading**: Spend 5 minutes reading this document to quickly get started with Neko Game.

![Neko Game home overview: playtime trends and game distribution](docs/screenshots/01-overview.png)

## Features
- **Game Tracking**: Automatically tracks and records game playtime with detailed statistics.
- **Gacha Analysis**: One-click analysis for gacha data from Wuthering Waves, Honkai Star Rail, Genshin Impact, and Zenless Zone Zero. Links are automatically copied.
- **Wish History & Sharing**: Character / weapon artwork and avatars, luck ratings, pull forecasts, and wish trends; records can be grouped by month and exported as history share images.
- **Artwork Resources**: Download character and weapon / Light Cone / W-Engine / Motive offline asset packs per game, with incremental updates and local caching.
- **Silver Palace Revelation Records**: Syncs records from the local CN, Global and Bilibili PC clients, or imports JSON backups, and analyzes 5-star / 4-star counts, average pulls per 5-star, limited UP share, pity progress, and Reactor Crystal equivalents. Imports SilverPalaceGachaStats backups and exports UIGF v4-shaped JSON (under a `silverpalace` section; UIGF has not yet assigned an official game code).
- **Gacha Data Import/Export**: Supports UIGF 4.0 export/import for Genshin, Honkai Star Rail, and Zenless Zone Zero. Wuthering Waves data can be exported to Excel.
- **Game Library Management**: Easily add, edit, and delete games from your library for tracking.
- **Automatic Game Detection**: When the home screen is empty on first launch, automatically detects installed popular gacha, online, and Steam / Epic single-player games. You can also rescan and choose games from the game library menu at any time.
- **Data Analysis**: Visualize trends and gain insights into your gaming habits through rich analytics.
- **Seamless Usage**: Minimize to system tray, run in the background, and enable auto-start at login.
- **Data Storage**: Safely store game data locally or configure automatic cloud upload. [Configuration Guide](https://gitee.com/sunmmerneko/utils/blob/master/info/infoTips.md)
- **Automatic Data Sync**: Sync data across devices via GitHub or Gitee. (Mobile support requires the corresponding app version, downloadable from Baidu Cloud.)
- **High Performance, Low Resource Use**: Optimized for low power consumption and high efficiency without impacting your daily usage.
- **Stay Up-to-Date**: Receive notifications for new versions and enjoy automatic updates.

## Installation
- **From Releases** (Recommended): Download the latest `.exe` file from the [Releases page](https://github.com/Summer-Neko/NekoGame/releases) and install.
- **From Baidu Cloud**: Download the archive from [Baidu Cloud](https://pan.baidu.com/s/13IdCeOVPxHfxVpq2vO_8kw?pwd=4l1a), extract it, and install.

## Developer Installation

- Run [start-dev.cmd](start-dev.cmd) to launch the development build and choose a mode: `1` keeps test data in `%APPDATA%\NekoGame-dev` across restarts; `2` uses a separate `%APPDATA%\NekoGame-dev-fresh` profile that is cleared every time you launch it. You can also run `start-dev.cmd test` or `start-dev.cmd fresh` directly. The development build can run alongside the installed app.
- Run [build-win.cmd](build-win.cmd) to create a Windows x64 test installer in `dist/test-build`.
- Run `npm test` to run the project tests.

1. Clone this repository:
   ```bash
   git clone https://github.com/Summer-Neko/NekoGame.git
   ```
2. Navigate to the project directory:
   ```bash
   cd nekogame
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Run the app in development mode:
   ```bash
   npm start
   ```

## Usage Guide
- **Sync region** Open Settings → Sync region on a gacha page. Each page remembers its selection and defaults to Auto. The choice applies to the next refresh. All saved accounts and records remain available.
- **Silver Palace** Sign in on PC and refresh. If multiple clients are installed, pick a channel for this refresh, or set a fixed channel in sync settings. CN and Global use the existing session-based sync. Global supports automatic region detection and manual selection of Asia, HK/MO/TW, Europe or Americas.
  - **Bilibili** Sign in to the game, choose Bilibili and click Refresh, then follow the guide: click Start, open each desired banner's Revelation Records in the game, and end the sync when done. While active, NekoGame temporarily sets the current user's system proxy and trusts a certificate limited to the gacha host. It restores both when the sync ends, is cancelled, or the app exits. Accelerator/TUN or automatic proxy (PAC) setups may need to be turned off first. Existing JSON backups can still be imported from Settings.
  - The official CN and Bilibili clients share their numeric UID. Global regional accounts are stored separately in the local database and exported with their `region`.
- **Other games** Open the in-game history for your server first. Genshin Impact, Miliastra, Star Rail and Zenless Zone Zero can filter by the region in the history link. Choose Global with automatic region detection if the link omits that field. Wuthering Waves supports CN and Global client selection.
- **Add a Game**: Click "Add Game," fill in the required details (name, icon, poster, and game path—ensure the path points to the game's main executable, not the launcher), and save.
- **Edit a Game**: Select a game from the library, click "Edit," update its details, and save changes.
- **Delete a Game**: Use the "Delete" option in the game's details menu to remove it and its related data.
- **Settings**: Enable all three general options for seamless usage. Configure data sync and custom window options here.
- **Game Images**: Obtain images from [SteamGridDB](https://www.steamgriddb.com/) (recommended, search with the English name of the game). Animated images are supported.
- **Time Tracking**: Games in the library will automatically track usage time without manual intervention.

## Project Screenshots

The screenshots use demo data.

### Game Library

![Game library: playtime statistics, activity calendar, and playtime trends](docs/screenshots/05-library.png)

### Silver Palace Revelation Analysis

![Silver Palace revelation analysis: multi-month records, luck ratings, and limited UP share](docs/screenshots/02-silver-palace.png)

### Gacha Analysis

![Genshin Impact gacha analysis: ratings, rarity distribution, and multi-month records](docs/screenshots/03-gacha-analysis.png)

### Pull Forecast

![Genshin Impact pull forecast: next 5-star chance and future UP probability curve](docs/screenshots/04-gacha-forecast.png)

## Troubleshooting & Roadmap
### Common Issues
- **Missing Tray Icon**: Ensure the icon path is correct in the packaging configuration.
- **Gacha Records Not Found**: Confirm the game is installed correctly and has not been manually moved.
- **Unrecorded Playtime**: Reload the app or use the refresh function to restart tracking. Verify that the selected path points to the game's main executable, not the launcher.
- **Invalid Path or Images**: Check for special characters in file paths and ensure images are correctly referenced. Verify the file extensions are valid.
- **Permission Errors**: If the error message includes `gameTracker.js`, it can be ignored. Restart the app if it persists.
- **Unknown Publisher Warning**: This can be safely ignored.
- **Slow Gacha Link Retrieval**: For Genshin Impact and Zenless Zone Zero, log files change with each version. To avoid frequent updates, version configurations are hosted on [GitHub](https://github.com/Summer-Neko/utils/blob/main/GetUrl/version-Genshin.json), which might cause delays.

### Known Limitations
- Playtime tracking in complex environments may require further optimization.
- Gacha analysis and import/export are mainly tested on the Chinese servers; international server support varies by game.
- Handling of very old playtime data (e.g., from 10 years ago) needs improvement.
- Current analytics display only up to six months of playtime data (older data is not deleted but not actively displayed).

### Future Updates
- i18n (Internationalization) support
- Additional functionalities
- Optimized data visualization

## Asset Usage Instructions

- The background illustrations and project icons displayed on this page are sourced from the internet. I sincerely thank the artists for their contributions. If you are the author or believe that certain illustrations should not be used, or if you are willing to provide artist information, please contact me.
- The character and weapon (W-Engine / Light Cone / Motive) indexes, images, and framing configurations used by gacha analysis come from our separately maintained [NekoGame-Art](https://github.com/Summer-Neko/NekoGame-Art) repository. See that repository for the full sources and attribution.
- The app downloads indexes and offline art packs from NekoGame-Art when needed, and some artwork may be fetched directly from public community sources. Gacha analysis, version checks, and application updates may also request public sources on demand (including community artwork sources such as Nanoka, StarRailRes, Encore, and SilverPalaceWiki, as well as this repository's Releases and the Summer-Neko/utils version configuration). Downloads are used only for asset caching, configuration, and application updates, and do not contain player gacha records.
- This application utilizes the [UIGF API](https://uigf.org/en/api.html) for mutual conversion between `item_id` and `name`.
