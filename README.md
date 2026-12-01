# StreamSave

A video downloader that runs on **your own computer** and opens in your web browser. Paste a video link, choose a quality, and save the result.

You do not need web hosting, a domain, Docker, or a paid subscription. You do need an internet connection, free disk space, and the tools below. Downloads use your own internet connection.

## Windows: double-click to start

After installing **Node.js 22+**, **yt-dlp**, and **FFmpeg** (step 1 below), download and extract this project from GitHub (step 2). Then double-click **`Start Downloader.bat`** in the extracted folder.

The launcher will:

1. Check that Node.js, yt-dlp, and FFmpeg can run.
2. Install the app's npm dependencies on the first run if they are missing (internet access required).
3. Start the server for **this computer only**.
4. Open your default browser automatically once the server is listening.

**No terminal commands or `.env` file are needed to start the app this way.** A terminal window still opens to keep the server running and show errors. Leave it open; press **Ctrl+C** to stop. Next time, simply double-click the batch file again. Close the existing server window before launching a second copy.

The launcher reads optional settings from `.env`, but always overrides the network binding, browser origin, and HTTPS-cookie settings for safe local HTTP use. A custom `PORT` is supported, and the browser opens the matching address. It does not modify `.env`. Node.js, yt-dlp, and FFmpeg must be installed separately; they are not bundled in an executable.

If startup fails, the window stays open with a message. See **Troubleshooting** below. For manual startup or macOS/Linux, follow all the steps below.

> Only download content you own or have permission to save. Respect copyright, website terms, and applicable laws. This app does not bypass DRM or login restrictions.

## What you need

| Tool | Why you need it |
| --- | --- |
| **Node.js 22 or newer** | Runs the app. Its installer includes **npm**, which installs the app's dependencies. |
| **yt-dlp** | Retrieves videos from supported sources. It is installed separately, not by npm. |
| **FFmpeg** | Merges separate video and audio tracks into one local file, including YouTube Shorts. |
| **A modern browser** | Displays the interface: Chrome, Edge, Firefox, or Safari. |

Windows, macOS, and Linux setup instructions are below. Git is optional: downloading the ZIP is enough.

**FFmpeg is required by the launcher.** Separate audio/video streams are downloaded through the guarded proxy and merged locally into MKV without re-encoding. Combined streams retain their original container. Node.js is explicitly enabled as yt-dlp's JavaScript runtime; no additional runtime installation is needed.

## 1. Install Node.js, yt-dlp, and FFmpeg

### Windows

1. Download and install the current **LTS** version of [Node.js](https://nodejs.org/en/download). It must be version 22 or newer. Keep the installer's default options, including adding Node.js to PATH.
2. Open **PowerShell** or **Windows Terminal** and run:

   ```powershell
   winget install --id yt-dlp.yt-dlp -e
   winget install --id Gyan.FFmpeg -e
   ```

3. Close and reopen the terminal so it can find the newly installed programs.

If `winget` is unavailable, follow the [official yt-dlp installation instructions](https://github.com/yt-dlp/yt-dlp#installation). You can also download `yt-dlp.exe` from the [official releases](https://github.com/yt-dlp/yt-dlp/releases/latest). See **Troubleshooting** below to tell the app where that executable is saved.

### macOS

Install the current Node.js LTS version from [nodejs.org](https://nodejs.org/en/download). If you already use [Homebrew](https://brew.sh/), install yt-dlp in Terminal with:

```sh
brew install yt-dlp
brew install ffmpeg
```

Without Homebrew, use the [official yt-dlp installation instructions](https://github.com/yt-dlp/yt-dlp#installation).

### Linux

Install Node.js **22 or newer** using the [official installation options](https://nodejs.org/en/download). Your distribution's default package may be older, so check the version afterward.

Install yt-dlp using the [official installation instructions](https://github.com/yt-dlp/yt-dlp#installation) for your distribution. If you choose the Python installation method, also install the Python version required by yt-dlp.

Install FFmpeg using your distribution's package manager. For Python-based yt-dlp installations, install/update `yt-dlp[default]` to include its YouTube EJS components. Official yt-dlp executables already bundle these components; the app does not fetch remote JavaScript components at runtime.

### Check that everything is installed

Open a **new terminal window** and run these commands one at a time:

```sh
node --version
npm --version
yt-dlp --version
ffmpeg -version
```

Each should print a version number. Node.js should show `v22` or higher. If a command is not recognized, finish installing that tool before continuing, or see **Troubleshooting**.

## 2. Download this project from GitHub

1. At the top of this repository's GitHub page, click the green **Code** button.
2. Select **Download ZIP**.
3. Extract the ZIP into a folder on your computer. On Windows, right-click it and select **Extract All**.
4. Open the extracted folder. Find the folder that contains **`package.json`** and **`server.js`**. Sometimes there is an extra folder inside the extracted folder.
5. Open a terminal in that folder:
   - **Windows:** right-click an empty area in the folder and select **Open in Terminal**.
   - **macOS/Linux:** open Terminal, type `cd` followed by a space, drag the project folder into the terminal, and press Enter. Alternatively, use your file manager's **Open in Terminal** option if available.

> Run all remaining commands from this project folder, not from inside the ZIP and not from the `public` or `src` folder.

If you prefer Git, clone this repository using the URL shown under **Code**, then open a terminal in the cloned folder. The remaining steps are the same.

## 3. Install the app's dependencies

**Windows double-click users:** the launcher handles this when dependencies are missing. Steps 3–5 are the manual alternative.

Run:

```sh
npm ci --omit=dev
```

Wait until the command finishes. This installs the packages needed by the web app into a `node_modules` folder. It does **not** install yt-dlp.

You normally only need to do this once, and again after downloading a newer version of the project.

## 4. Set up local-only access

Create a plain-text file named **`.env`** in the project folder, next to `package.json`. Paste these lines into it and save:

```dotenv
HOST=127.0.0.1
PORT=3000
NODE_ENV=development
COOKIE_SECURE=false
PUBLIC_ORIGIN=http://127.0.0.1:3000
```

- The filename must be **`.env`**, not `.env.txt`. On Windows, enable **View → Show → File name extensions** in File Explorer to check it.
- `127.0.0.1` means **this computer only**. This keeps the app from listening on your local network.
- For this local setup, **do not copy `.env.example` unchanged**: that example is configured for public HTTPS hosting.
- The `.env` file is ignored by Git so your local settings are not normally uploaded.

## 5. Start the app

Run:

```sh
node --env-file=.env server.js
```

Leave that terminal window open. When you see:

```text
Downloader listening on 127.0.0.1:3000
```

open this exact address in your browser:

**http://127.0.0.1:3000**

> Do not double-click `public/index.html`. The interface needs the running Node.js server. Use the address above consistently rather than switching between `localhost` and `127.0.0.1`.

### Starting it again later

On Windows, you can simply double-click **`Start Downloader.bat`**. Otherwise:

Open a terminal in the project folder and run the same start command:

```sh
node --env-file=.env server.js
```

You do not need to reinstall the dependencies every time.

### Stopping it

Press **Ctrl+C** in the terminal. Stopping the server interrupts unfinished downloads and removes browser access to previously generated file links.

## 6. Download a video

1. Copy the URL of a public video you are allowed to download.
2. Paste it into **Video URL**.
3. Choose a quality, or select **Best Available**.
4. Click **Download** and watch the progress.
5. **Keep the page and terminal open** until the download completes. Closing or refreshing the page cancels queued or active work.
6. Under **Your Temporary Files**, click the file's download icon to save a permanent copy. Your browser will use its usual download folder or ask where to save it.

**Important:** the first download creates a temporary file for the app. Use the download icon to save your own copy before it expires.

## Where are the files saved?

- The app stores working files under **`downloads/public-jobs/`** in the project folder.
- Completed files expire **one hour after completion**, with cleanup normally checking every 30 seconds while the app is running.
- Your saved copy, downloaded through the browser, is not deleted by the app.
- File links belong to the browser session that created them. Another browser, a private window, clearing cookies, session expiry, or restarting the server can make those links unavailable.
- Sessions last **24 hours** by default. Old files left by a server restart are cleaned after expiry when the app runs again.

This is temporary storage, not a permanent video library.

## Supported websites and limitations

The app uses [yt-dlp](https://github.com/yt-dlp/yt-dlp), but **it does not support every site or format that yt-dlp supports**. The current web configuration deliberately accepts a narrower set of downloads:

- Public, non-DRM content available as **direct HTTP/HTTPS streams**, either combined or separate audio/video tracks. Separate tracks are merged locally by FFmpeg.
- No login-required content, imported browser cookies, live streams, playlist downloading, or HLS/DASH manifest downloads. Direct HTTPS tracks labelled `mp4_dash` or `webm_dash` by yt-dlp are supported; manifest-based downloads remain disabled.
- Quality choices cap the height for landscape videos and the width for portrait videos such as Shorts (when aspect ratio metadata exists). They do not upscale videos or guarantee that a specific quality exists.
- Missing duration or resolution information is accepted, so those metadata-based limits cannot always be enforced. Byte and execution-time limits still apply.
- A source can fail because of website changes, regional restrictions, bot protection, or unavailable formats. An extractor appearing in [yt-dlp's supported-sites list](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md) is not a guarantee that this app can download from it.
- Private-network destinations, custom ports, and IPv6-only hosts are blocked by the download network guard.

Keep yt-dlp updated using the same method you used to install it. For example, use `winget upgrade --id yt-dlp.yt-dlp -e` on Windows or `brew upgrade yt-dlp` with Homebrew.

## Default limits

These safeguards also apply when running locally:

| Setting | Default |
| --- | --- |
| Final file size | 200 MiB |
| Reported video duration | 15 minutes |
| Running download time | 15 minutes |
| Active downloads across sessions | 2 |
| Waiting downloads | 10 |
| Queued or active downloads per session | 1 |
| Download attempts per IP address | 10 per hour, including invalid attempts |
| Temporary file lifetime | 1 hour after completion |
| Managed storage budget | 5 GiB, with conservative per-job reservations |

### Optional: change local settings

Add settings to your `.env` file and restart the app. For example:

```dotenv
DOWNLOADS_PER_IP_HOUR=30
FILE_TTL_SECONDS=7200
MAX_DURATION_SECONDS=1800
JOB_TIMEOUT_SECONDS=1800
```

This allows 30 attempts per hour, keeps completed files for two hours, and raises the reported-duration and execution-time limits to 30 minutes. It does not remove source restrictions or increase the file-size limit.

To change the port, update **both** `PORT` and `PUBLIC_ORIGIN`. For example, use `PORT=3001` and `PUBLIC_ORIGIN=http://127.0.0.1:3001`, then open that address.

For more configuration details, see [DEPLOYMENT.md](./DEPLOYMENT.md). The old `src/config.js` settings apply to the historical CLI, **not** this web app.

## Troubleshooting

### “node”, “npm”, or “yt-dlp” is not recognized / command not found

Install the missing tool and close and reopen your terminal. **PATH** is the list of folders your computer searches for commands. The tool's installation instructions explain how to add it to PATH.

If you downloaded yt-dlp manually, add its **full executable path** as `YTDLP_PATH` in `.env`. Use the actual location on your computer. On Windows, forward slashes in paths work too; quote the value if it contains spaces. Restart the app after changing it.

For FFmpeg installed manually, set `FFMPEG_PATH` to the full path of `ffmpeg.exe` (or the `ffmpeg` executable on macOS/Linux). Restart the app after installation or configuration changes. FFmpeg is not installed by npm either.

### PowerShell says “npm.ps1 cannot be loaded”

Use `npm.cmd` instead of `npm`, for example:

```powershell
npm.cmd ci --omit=dev
```

You do not need to relax your system's script-execution policy.

### npm cannot find package.json

Your terminal is in the wrong folder. Open it in the extracted project folder containing `package.json` and `server.js`, then try again.

### The browser says the site cannot be reached

Check that the terminal is still running without errors. Open **http://127.0.0.1:3000**, not HTTPS, and use the port configured in `.env`.

### “EADDRINUSE” / address already in use

Another app or another copy of this downloader is using the port. Stop that process, or change both `PORT` and `PUBLIC_ORIGIN` as described above.

### “Please submit downloads from this website” / session errors

Open the exact address specified by `PUBLIC_ORIGIN`. Enable cookies and refresh the page. For local HTTP, use `NODE_ENV=development` and `COOKIE_SECURE=false` in `.env`, then restart. Avoid switching between `localhost` and `127.0.0.1` during a session.

### “The downloader is not installed on the server”

Here, “server” means the app running on **your computer**. Check `yt-dlp --version`, or configure `YTDLP_PATH` as described above. Installing npm dependencies does not install yt-dlp.

### A video fails or produces no supported file

The app reports specific failures for unavailable formats, missing FFmpeg, login restrictions, bot verification, and network errors without exposing raw downloader logs. Try **Best Available**, check `ffmpeg -version`, and update yt-dlp. For a JavaScript extraction error, update the official executable or the Python `yt-dlp[default]` package. Bot checks and login restrictions cannot be bypassed by this app. Being able to watch a video in your browser does not mean this app can download it.

### “Hourly download limit reached” / server capacity reached

Wait for the limit to reset or completed files to expire, or adjust your local settings. Downloads share the computer's limits across browser sessions. Ensure the drive also has free space; the app's storage budget is not a filesystem quota.

### A completed file has disappeared

It may have expired, or its session may have been lost. Download it again and save a copy through the browser's file download icon before expiry.

## Updating the project

1. Save any files you want to keep through the browser and stop the app with **Ctrl+C**.
2. Download and extract the latest ZIP from GitHub, or use `git pull` if you cloned the repository.
3. Keep your local `.env` settings. If you extracted into a new folder, copy your `.env` there.
4. Run `npm ci --omit=dev` in the updated project folder.
5. Start with `node --env-file=.env server.js`.

Also update yt-dlp periodically; website compatibility changes independently of this project.

## For contributors

Run the automated backend and frontend tests with:

```sh
npm test
```

The tests use Node.js's built-in test runner and do not require actual video downloads. The historical CLI and development tooling require the development dependencies (`npm ci`); they are not needed for the current web app and include older packages.

`npm start` and `npm run web` both start `server.js`, but **do not load `.env` automatically**. The explicit `node --env-file=.env server.js` command is recommended for the local setup above. Without `HOST` configuration, the server defaults to listening on all network interfaces, not just your computer.

## Privacy and hosting

In this local setup, the Node.js app processes URLs and temporary files on your computer. It connects to the video source and any services needed for extraction; those services can see your network requests. It does not import your browser's logged-in sessions.

Keep the local-only configuration unless you intentionally want network access. Do not port-forward or expose the app publicly without reviewing [DEPLOYMENT.md](./DEPLOYMENT.md). Publishing the source on GitHub does **not** publish a running downloader: each user installs and runs their own copy.

## License

[MIT](./LICENSE).

The bundled Poppins fonts are licensed separately under the [SIL Open Font License 1.1](./public/fonts/OFL.txt).