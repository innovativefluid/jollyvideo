# Changelog

## 0.8.1

A performance, security and visual pass.

- Seeking: quick arrow-key presses add up instead of getting lost, and the bar no longer jumps back for a moment after a seek. A burst of seeks starts ffmpeg once, not once each.
- The panel: the controls no longer jump up and down as captions change, a long queue scrolls by itself below them, times do not wobble, and phones no longer open the keyboard with the panel.
- A livestream that drops is looked up again as the same stream, even when it came from a search, and ahead of the queue. One that ended while it was queued plays as a video.
- Trying every caption language can no longer hold up videos.
- ffmpeg no longer sees the server's environment variables, searches stay out of Sharkord's activity log, and titles cannot reverse the text around them.
- Fewer keyframes in videos with many cuts, and less work for the time bar's preview images. Images of videos no longer playing are not served any more.
- The log says so when a video's picture stops while the sound goes on, and shows yt-dlp's warnings when it fails.

## 0.8.0

Needs Sharkord 0.0.35 or newer (plugin SDK 3). Sharkord turns the plugin off when it updates to 0.0.35: turn it back on under Server settings → Plugins → Permissions.

- The *Moderator roles* setting is now Sharkord's own plugin permission *Moderate the player*, given to roles under Server settings → Plugins → Permissions. Members who can move members are still moderators.
- Built and tested against Sharkord 0.0.35.

## 0.7.1

- Fixed: the picture froze and went black 10 to 40 seconds into a video while the sound went on. ffmpeg read YouTube's MP4 video only as far as it had downloaded when playback started.
- YouTube's VP9 video is now preferred over H.264, since it plays reliably while it downloads. A seek into an MP4 video that is still downloading waits for the download.

## 0.7.0

Needs Sharkord 0.0.34 or newer.

- A popcorn mark beside a voice channel's name in the channel list while it plays a video, with the title on hover. A private channel's mark shows only to those who can see the channel.
- Setting *Voice channels*: limit adding videos to some voice channels. What already plays elsewhere can still be controlled and stopped.
- Setting *Moderator roles*: roles that can lock the player and control it while locked, besides members who can move members. `/watch-lock` is open to them too.

## 0.6.1

Maintenance for Sharkord 0.0.31.

- The release's `.tar.gz` can be dropped on Server settings → Plugins to install or update, without a restart.
- Built and tested against Sharkord 0.0.31 on Bun 1.4.4; dependencies updated (React 19.3, mediasoup 3.32, Tailwind 4.3, lucide-react 1.70).
- Removed unused exports; the video title keeps its two lines with Sharkord 0.0.31's styles.

## 0.6.0

- The time bar's preview shows a small picture of the video at that time, from YouTube's storyboards (fetched through the server like the thumbnails).

## 0.5.0

- The time bar shows the time (and chapter) under the mouse, and where a drag goes; it seeks when let go. It is easier to hit.
- YouTube chapters: marks on the time bar, and the chapter playing under the title.

## 0.4.0

- Captions: the Captions button in the panel shows the video's captions under the controls, for you alone, in the language you pick. The uploader's captions come first, then YouTube's automatic ones in the video's language.

## 0.3.2

- The stream shows the video's title and thumbnail again, in private voice channels too.

## 0.3.1

A performance and security pass.

- About a quarter less CPU per video, and YouTube's Opus sound is passed through instead of encoded again.
- One YouTube lookup per video instead of three; only the next few queued videos are looked up ahead.
- The next video downloads once the one playing is in, and reordering the queue no longer starts and stops downloads.
- Stopped downloads no longer leave 80 MB behind in the temp folder each time.
- Installing ffmpeg needs about 20 MB of memory instead of 400 MB.
- One channel's lookups no longer hold up the others'.
- Long searches can no longer stop the panel updating for everyone in the channel.
- In private voice channels, the stream in the channel list no longer shows the video's title to the whole server.
- Someone a moderator disconnected can no longer control the player.
- Videos of unknown length are refused while there is a length limit.
- yt-dlp sees only the environment it needs, and prefers Deno or Node for YouTube's JavaScript.
- ffmpeg opens only local files and livestream playlists, in YouTube's formats.
- Releases are built in a job of their own, with pinned actions and build provenance.

## 0.3.0

- Videos start playing while they download, after about 20 seconds are in.
- YouTube playlist links add their videos to the queue.
- Drag queued videos into a new order, or move them with the arrow keys; clear the queue.
- German and Polish, following the browser's language.
- Downloads check the server's free disk space first.
- Tested end to end in a real Sharkord.

## 0.2.0

- Rewritten from scratch, now MIT licensed.
- A smaller panel in Sharkord's own style, opened from the voice controls.
- One ffmpeg per video for picture and sound, so they stay in sync.
- Thumbnails come through the server; browsers never contact YouTube.
- Settings cut down to quality, length limit, videos at once and yt-dlp updates.
