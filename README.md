# Stagedesk16

A 16-channel audio mixer that runs on your Mac, with an iPad as a full remote control.

Mix live mics, instruments, audio files and music from other Mac apps. Add EQ, dynamics and effects, trigger sound pads, make announcements, and record the main mix or every channel.

![The Stagedesk16 mixer: channel settings at the top and 16 faders below](docs/stagedesk16.png)

## Contents

- [Features](#features)
- [What you need](#what-you-need)
- [Install and start](#install-and-start)
- [Your first mix](#your-first-mix)
- [Connect an iPad](#connect-an-ipad)
- [How to use each feature](#how-to-use-each-feature)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Troubleshooting](#troubleshooting)
- [Project files](#project-files)
- [Privacy and security](#privacy-and-security)

## Features

**Mixing**
- 16 channels with gain, low cut, 4-band EQ, compressor, gate, pan, delay and polarity
- Starting points that load suitable settings for common sources
- Reverb and delay effects
- 4 aux mixes for monitors, 4 DCAs, and mute groups
- 10-band graphic EQ on the main mix and each aux, plus a limiter on the main mix
- Up to 100 scenes, with timed fades between them

**Shows**
- iPad remote with live meters, on the same Wi-Fi or over Tailscale
- Announce button that lowers the music while you talk
- 12 sound pads for jingles and effects
- Simple screen with only the controls you need during a show
- Music from Spotify, a browser or any other Mac app on its own channel
- Music fade out, automatic dip when someone speaks, and backup songs if the music stops
- Standard noise removal, and an AI voice filter that runs on the Mac

**Recording and safety**
- Record the main mix, or every channel as a separate 24-bit WAV file
- Automatic backups of your mix, scenes and pads
- Undo, and a lock against stray touches
- Test tone, pink noise and a finder for ringing frequencies

## What you need

| | |
|---|---|
| **Mac** | macOS 13 or later. Music from other apps needs macOS 14.4 or later. |
| **Processor** | The included apps are built for Apple silicon. On an Intel Mac, [build them yourself](#build-the-mac-apps). |
| **[Node.js](https://nodejs.org)** | The LTS version. [Bun](https://bun.sh) works too. |
| **[Google Chrome](https://www.google.com/chrome/)** | Recommended. Safari can't choose your output device and handles audio interfaces less well. |
| **iPad** | Optional. |
| **[Tailscale](https://tailscale.com/download)** | Optional. Needed only to use the iPad away from the Mac's Wi-Fi. |

There are no npm packages to install.

## Install and start

1. Install Node.js and Google Chrome.
2. Download this project with `git clone`, or choose **Code > Download ZIP** and unzip it. Put the folder somewhere you'll keep it.
3. If you downloaded the ZIP, macOS blocks the included apps because they are not notarized by Apple. If you trust this project, open Terminal in the project folder and run:

   ```bash
   xattr -dr com.apple.quarantine .
   ```

   You can [build the apps yourself](#build-the-mac-apps) instead.
4. Double-click **Stagedesk16.app**. Allow access to the folder if macOS asks.

The app starts the mixer, opens its window and keeps the Mac awake. Quit it to stop everything. Keep the app inside the project folder; to have it handy, drag it to the Dock.

**Other ways to start**

- Double-click **Start Stagedesk16.command**. Keep its Terminal window open while you mix.
- Run `node server.js` in the project folder, then open http://localhost:8080 in Chrome.

## Your first mix

1. If you see **Turn on sound**, press it.
2. Press **Play** to hear the demo band on channels 1–8.
3. Open **Inputs** and press **Turn on inputs**. Allow the microphone when asked.
4. Choose your mic or audio interface, then pick which input feeds each channel.
5. Choose your speakers or headphones under **Output**. Use headphones with live mics to avoid feedback.
6. Speak or play, and set **Gain** until the dot on the channel is green. Amber is hot, and red is clipping.
7. Press a channel number, open **Channel**, and pick a **Starting point**.
8. Bring up the fader.

## Connect an iPad

1. Put the iPad on the same Wi-Fi as the Mac.
2. On the Mac, press **Setup** and scan the code with the iPad's camera. The code includes the passcode.
3. In Safari, tap **Share > Add to Home Screen**. Stagedesk16 then opens like an app.

The iPad controls the desk; the sound stays on the Mac.

**Away from the Mac's Wi-Fi:** install Tailscale on both devices and sign in with the same account. Use the Tailscale address shown in `data/stagedesk.log`, or in the Terminal window if you used the `.command` file.

**Using the iPad's microphone:** Safari allows this only on a secure page. The first time you press **Announce** on the iPad, it walks you through a one-time certificate setup.

## How to use each feature

### Channels, EQ and dynamics

Press a channel number to select it.

- **Channel** has the name, color, input, EQ, noise removal, effect sends and groups. **Copy** and **Paste** move settings to another channel.
- **Dynamics** has the full compressor and gate. **Quick comp** sets the whole compressor with one value.
- **Output EQ** has the graphic EQ for each mix, and the main limiter.

### Monitor mixes

Pick an aux under **Fader layer**, and the faders set how much of each channel goes to that mix. Use **Listen to** to hear it.

### Scenes

Open **Scenes** and press **Store new scene** to save the whole mix. **Recall** fades to it over the **Fade time**. Channels under **Protected from recall** don't change.

### Audio files

**Load files** puts multitrack stems on free channels. You can also load one file from a channel's **Channel** tab.

### Music from other Mac apps

1. Play something in Spotify, a browser or another app.
2. Open **Music**, pick the app under **Music from this Mac**, and press **Bring in**.
3. The first time, allow **Stagedesk Audio** to record system audio.

The app goes quiet on its own and plays through the mixer. Press **Stop** to hear it normally again.

**Previous**, **Play / pause** and **Next** press the Mac's media keys. The first time, switch on **Stagedesk Keys** in **System Settings > Privacy & Security > Accessibility**.

- **Fade out music** turns down every music channel. Press it again to bring the music back.
- **Automatic dip** lowers the music while someone speaks into a mic you choose.
- **Backup music** offers your own songs if the music goes silent. Turn on **Start by itself** to play them without asking.

### Announcements

Tap **Announce** to talk, then **Stop talking** to finish. Or hold it and let go when you're done. It uses the microphone of the device you press it on. Set the voice level and music dip in **Effects**.

### Noise removal

- **Noise removal** reduces steady sounds such as fans, hiss and hum. It adds about 11 ms of delay to a channel.
- **AI voice** is better with typing, clicks and bumps. Use it for speech only, not singing or instruments. It adds about 30 ms of delay.

### Sound pads

Open **Pads** and press a button to play it. **Change pads** lets you rename a pad, load your own sound (up to 60 MB and 10 minutes), set its volume and color, or make it repeat.

### Simple screen

Press **Simple** for large music, mic and main faders, Announce, the music buttons and the pads. **Full desk** takes you back.

### Recording

Press **Record** to start and stop. Files are saved in `recordings/`.

To save each channel separately, set **Record saves** to **Every channel** in **Inputs**. Channels are recorded after Gain but before EQ, dynamics and faders. Allow about 0.5 GB per hour for each mono channel. To mix a take again, press **Load files** and choose its numbered files together.

### Backups

Your settings are backed up every 5 minutes when something has changed. To go back, open **Setup**, choose a backup and press **Restore**. Recordings and backup songs are not included.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Space` | Play or stop |
| `R` | Record |
| `A` | Announce |
| `1`–`9` | Play sound pads 1–9 |
| `M` | Mute or unmute the selected channel |
| `C` | Cue the selected channel |
| `←` `→` | Select another channel |
| `Ctrl+Z` or `Cmd+Z` | Undo |

## Troubleshooting

| Problem | What to try |
|---|---|
| macOS won't open the app | See step 3 of [Install and start](#install-and-start). |
| The app can't find its folder | Keep `Stagedesk16.app` next to `server.js`. After a ZIP download, run the command in step 3. |
| Port 8080 is busy | Quit the other program, or run `PORT=8100 node server.js` and open http://localhost:8100. |
| No sound | Press **Turn on sound**, then check the output in **Inputs**. |
| No microphone | Allow Chrome in **System Settings > Privacy & Security > Microphone**. |
| Only 2 inputs from a larger interface | Make an Aggregate Device in Audio MIDI Setup. |
| The iPad can't connect | Check that both devices are on the same Wi-Fi and the Mac app is open. Some guest networks block devices from reaching each other. |
| You need a new passcode | Quit the app, delete `data/passcode.txt`, and start it again. |

Sound passes through the browser, so expect roughly 10–40 ms of delay. That suits podcasts, practice, streaming and backing tracks. For performers' in-ear monitors, a hardware mixer is a better choice.

## Project files

| Path | What it is |
|---|---|
| `Stagedesk16.app` | Starts and stops the mixer |
| `Start Stagedesk16.command` | Does the same from Terminal |
| `server.js` | Local server, iPad link, recording and backups |
| `public/` | The mixer itself |
| `app/` | Source for `Stagedesk16.app` |
| `helper/` | Stagedesk Audio, which captures sound from other apps |
| `keys/` | Stagedesk Keys, which presses the media keys |
| `docs/` | The screenshot in this README |

These folders are created as you use the app and are not part of the repository: `data/`, `recordings/`, `backups/` and `backup music/`.

### Build the Mac apps

Install Apple's command line tools with `xcode-select --install`, then run this in the project folder:

```bash
bash app/build.sh
bash helper/build.sh
bash keys/build.sh
```

macOS may ask for the apps' permissions again after a rebuild.

## Privacy and security

- Mixing, recording and voice filtering happen on your Mac. There is no account and no cloud service. The page loads its fonts from Google Fonts when you're online.
- Other devices need the 6-digit passcode. The normal iPad address is not encrypted, so use a network you trust, or Tailscale.
- **Never share the `data/` folder.** It holds your passcode and private keys. `.gitignore` keeps it out of Git, along with your recordings and backups.

## Credits

The AI voice filter is [RNNoise](https://github.com/xiph/rnnoise), packaged by [Shiguredo](https://github.com/shiguredo/rnnoise-wasm). Its licenses are in [`public/voice/LICENSES.txt`](public/voice/LICENSES.txt).

## License

Stagedesk16 is available under the [MIT License](LICENSE). The AI voice filter in `public/voice` has its own licenses, listed in [`public/voice/LICENSES.txt`](public/voice/LICENSES.txt).
