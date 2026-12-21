/**
 * Video thumbnails and storyboards (the small frames the time bar previews),
 * fetched by the server so viewers' browsers never contact YouTube. Only
 * images of each channel's last two videos are served, and only the last few
 * asked for are kept in memory.
 *
 * The route has to be public (an <img> sends no token), so its URLs carry a
 * random key per voice channel, made at load: without it nobody can ask which
 * videos were played, and with one, only about that channel.
 */
import type { IncomingMessage, ServerResponse } from "http";

/** images kept in memory; a storyboard sheet is some 30-80 KB */
const MAX_KEPT = 150;
/** per channel: the one playing, and the one before while its stream card is still up */
const VIDEOS_KEPT = 2;
const MAX_BYTES = 512 * 1024;
/** a thumbnail YouTube would not give is not asked for again for this long */
const RETRY_AFTER_MS = 5 * 60_000;

type TLog = { error(...args: unknown[]): void };

const randomKey = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("hex");

/** where YouTube's images come from; nothing else is fetched */
export const isYouTubeImage = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && /^i\d?\.ytimg\.com$/.test(parsed.hostname) && !parsed.username && !parsed.port;
  } catch {
    return false;
  }
};

/** what one voice channel's URLs may ask for */
type TChannelImages = {
  key: string;
  /** video id → its storyboard sheets on YouTube, if it has any; oldest first */
  videos: Map<string, string[] | null>;
};

export class Thumbnails {
  /** YouTube image URL → image, or the fetch still running; the one asked for longest ago first */
  private readonly kept = new Map<string, Promise<Uint8Array | null>>();
  private readonly channels = new Map<number, TChannelImages>();
  private readonly byKey = new Map<string, TChannelImages>();

  constructor(
    private readonly base: string,
    private readonly log: TLog,
    private readonly fetchImage: (url: string) => Promise<Uint8Array | null> = fetchFromYouTube,
  ) {}

  /** the channel's images, with `videoId` among them */
  private open(channelId: number, videoId: string): TChannelImages {
    let channel = this.channels.get(channelId);
    if (!channel) {
      channel = { key: randomKey(), videos: new Map() };
      this.channels.set(channelId, channel);
      this.byKey.set(channel.key, channel);
    }
    if (!channel.videos.has(videoId)) {
      channel.videos.set(videoId, null);
      if (channel.videos.size > VIDEOS_KEPT) channel.videos.delete(channel.videos.keys().next().value as string);
    }
    return channel;
  }

  /** allows the video's thumbnail in a voice channel and returns the URL to show it with */
  url(channelId: number, videoId: string): string {
    return `${this.base}/thumb/${this.open(channelId, videoId).key}/${videoId}.jpg`;
  }

  /** allows the video's storyboard sheets in a voice channel; the URL has `{n}` for the sheet's number */
  storyboard(channelId: number, videoId: string, sheets: string[]): string {
    const channel = this.open(channelId, videoId);
    channel.videos.set(videoId, sheets);
    return `${this.base}/thumb/${channel.key}/${videoId}/sb{n}.jpg`;
  }

  /** the channel plays nothing any more: its URLs stop working */
  forget(channelId: number): void {
    const channel = this.channels.get(channelId);
    if (!channel) return;
    this.channels.delete(channelId);
    this.byKey.delete(channel.key);
  }

  /** the YouTube image a path stands for, if it may be asked for */
  private sourceOf(key: string, videoId: string, sheet: string | undefined): string | undefined {
    const videos = this.byKey.get(key)?.videos;
    if (!videos?.has(videoId)) return undefined;
    if (sheet === undefined) return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
    const source = videos.get(videoId)?.[Number(sheet)];
    return source && isYouTubeImage(source) ? source : undefined;
  }

  private image(source: string): Promise<Uint8Array | null> {
    let image = this.kept.get(source);
    if (image) {
      this.kept.delete(source);
      this.kept.set(source, image);
    } else {
      image = this.fetchImage(source).catch((error) => {
        this.log.error("[thumbnails]", error instanceof Error ? error.message : error);
        return null;
      });
      this.kept.set(source, image);
      while (this.kept.size > MAX_KEPT) this.kept.delete(this.kept.keys().next().value as string);
      void image.then((bytes) => {
        if (!bytes) setTimeout(() => this.kept.get(source) === image && this.kept.delete(source), RETRY_AFTER_MS).unref?.();
      });
    }
    return image;
  }

  handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const match = /\/thumb\/([0-9a-f]{32})\/([\w-]{11})(?:\/sb(\d{1,3}))?\.jpg(?:\?|$)/.exec(req.url ?? "");
    const source = match ? this.sourceOf(match[1]!, match[2]!, match[3]) : undefined;
    const bytes = source ? await this.image(source) : null;
    if (!bytes) {
      res.writeHead(404, { "Cache-Control": "no-store" }).end();
      return;
    }
    res
      .writeHead(200, {
        "Content-Type": "image/jpeg",
        "Content-Length": bytes.byteLength,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      })
      .end(bytes);
  };
}

const fetchFromYouTube = async (url: string): Promise<Uint8Array | null> => {
  if (!isYouTubeImage(url)) return null;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  if (!response.ok || !response.body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) {
      await response.body.cancel().catch(() => {});
      return null;
    }
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  // JPEG files start with FF D8
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? new Uint8Array(bytes) : null;
};
