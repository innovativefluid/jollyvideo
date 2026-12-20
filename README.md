# Jollyvideo

Watch YouTube together in Sharkord voice channels.

![Jollyvideo playing a video in a Sharkord voice channel](docs/screenshot.png)

## Install

1. Download `jollyvideo-<version>.tar.gz` from [Releases](https://github.com/innovativefluid/jollyvideo/releases/latest).
2. Drop it on Server settings → Plugins (Sharkord 0.0.35 or newer) and turn the plugin on. Updates go the same way, without a restart.

Or unpack `jollyvideo-<version>.zip` into Sharkord's `plugins` folder (`~/.config/sharkord/plugins`, in Docker `/home/bun/.config/sharkord/plugins`), restart Sharkord and turn it on.

On first start the server downloads yt-dlp and ffmpeg, checked against their SHA-256.

## Use

Join a voice channel and click the popcorn button next to the camera button. Paste a YouTube video, playlist or livestream link, or type a search. A video starts once its first 20 seconds have downloaded.

Drag queued videos to reorder them. The captions button shows the video's captions in the panel, for you alone. Moderators (*Move members*, and roles given Jollyvideo's *Moderate the player* permission under Server settings → Plugins → Permissions) can lock the player so only they control it. A popcorn mark beside a voice channel's name shows that it plays a video; point at it for the title.

Commands: `/watch`, `/watch-skip`, `/watch-stop`, `/watch-lock`, `/watch-update`.

## Settings

Video quality (480p to 1080p, 30 or 60 fps), longest video, videos at once across the server, the voice channels videos can be added in, and weekly yt-dlp updates. A 720p60 video keeps about half a CPU core busy, 1080p60 about one.

If YouTube asks the server to sign in, put a `cookies.txt` into `plugin-data/jollyvideo/bin` in Sharkord's folder. Take it from a spare Google account: everyone's searches and videos go through it, private ones included.

## Development

```sh
bun install
bun run sharkord   # Sharkord's source, for the class check, preview and end-to-end test
bun run check
bun run test       # also test:media, test:e2e
bun run build
bun run preview    # the panel with Sharkord's styles, without a server
```

Releases: Actions → Release → Run workflow.

## License

MIT
