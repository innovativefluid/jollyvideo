/**
 * Real ffmpeg into a real mediasoup router, checked the way a viewer receives
 * it. Needs an ffmpeg with libx264 and libopus: JOLLYVIDEO_FFMPEG, or one on PATH.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import * as mediasoup from "mediasoup";
import type { Producer, Router, Worker } from "mediasoup/types";
import os from "os";
import path from "path";
import type { TPlayer } from "../../src/contract";
import { h264Level, startEncoder, type TEncoder } from "../../src/server/encoder";
import { onLoad, onUnload } from "../../src/server/index";
import { createOutput, type TVoice } from "../../src/server/output";
import { QUALITIES, type TQuality } from "../../src/server/settings";
import { fakeHost, fakeYtDlp } from "../helpers/fake-host";
import { capture } from "../helpers/rtp";
import { SHARKORD_CODECS } from "../helpers/sharkord";

const ffmpeg = process.env.JOLLYVIDEO_FFMPEG ?? Bun.which("ffmpeg");
if (!ffmpeg) throw new Error("the media tests need ffmpeg: set JOLLYVIDEO_FFMPEG or put it on PATH");

const dir = mkdtempSync(path.join(os.tmpdir(), "jv-media-"));
const fixture = path.join(dir, "fixture.mkv");
let worker: Worker;
let router: Router;

const run = async (args: string[]) => {
  const child = Bun.spawn([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", ...args], { stderr: "pipe" });
  if ((await child.exited) !== 0) throw new Error(await new Response(child.stderr).text());
};

/** a voice runtime that keeps the streams it is given */
const recordingVoice = () => {
  const streams: { producers: { audio?: Producer; video?: Producer }; removed: boolean }[] = [];
  const voice: TVoice = {
    getRouter: () => router,
    createStream: (options) => {
      const stream = { producers: options.producers, removed: false };
      streams.push(stream);
      return {
        update: (update) => {
          if (update.producers) {
            stream.producers.audio?.close();
            stream.producers.video?.close();
            stream.producers = update.producers;
          }
        },
        remove: () => {
          stream.removed = true;
        },
      };
    },
  };
  return { voice, streams };
};

type TPlayExtra = { live?: boolean; start?: number; follow?: boolean; length?: number; growing?: () => boolean };

/** plays `input` until ffmpeg has sent media, and returns what is on air */
const play = async (quality: TQuality, input: string | { video: string; audio: string }, extra: TPlayExtra = {}) => {
  const { voice, streams } = recordingVoice();
  const output = createOutput(voice, 1, "test");
  const connection = await output.connect(h264Level(quality).profileLevelId);
  let onAir!: () => void;
  const started = new Promise<void>((resolve) => (onAir = resolve));
  const encoder: TEncoder = startEncoder(
    { ffmpeg, input, live: extra.live ?? false, follow: extra.follow, start: extra.start ?? 0, length: extra.length, quality, video: connection.video, audio: connection.audio },
    {
      started: () => {
        output.publish(connection, { title: "t" });
        onAir();
      },
      growing: extra.growing,
    },
  );
  await Promise.race([started, encoder.exited.then((exit) => Promise.reject(new Error(`ffmpeg exited ${exit.code}: ${exit.error}`)))]);
  return { output, encoder, stream: streams[0]!, streams };
};

/** checks every `every` ms until `check` holds or `ms` have passed */
const until = async (check: () => boolean, ms: number, every = 100) => {
  for (const end = Date.now() + ms; !check() && Date.now() < end; ) await Bun.sleep(every);
  return check();
};

const measure = async (producer: Producer, ms: number) => {
  const captured = await capture(router, producer);
  await Bun.sleep(ms);
  captured.close();
  return captured;
};

beforeAll(async () => {
  // 1080p60 with stereo sound, long enough for every test
  await run([
    "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=60:duration=30",
    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=30",
    "-c:v", "libx264", "-preset", "ultrafast", "-g", "60", "-c:a", "libopus", "-ac", "2", fixture,
  ]);
  worker = await mediasoup.createWorker({ logLevel: "error" });
  router = await worker.createRouter({ mediaCodecs: SHARKORD_CODECS });
}, 60_000);

afterAll(() => {
  worker?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("a file", () => {
  it("arrives at 30 fps in Constrained Baseline 3.1, with a keyframe every second, and sound", async () => {
    const { encoder, stream, output } = await play(QUALITIES["720p30"]!, fixture);
    // past ffmpeg's initial half second burst
    await Bun.sleep(1000);
    const [video, audio] = await Promise.all([measure(stream.producers.video!, 3000), measure(stream.producers.audio!, 3000)]);
    await encoder.stop();
    output.remove();
    // 30 fps from a 60 fps source; and it keeps up: a busy 2-core runner can drop a few of the 90
    expect(video.fps()).toBeGreaterThan(28);
    expect(video.fps()).toBeLessThan(32);
    expect(video.frames).toBeGreaterThanOrEqual(75);
    expect(video.keyframes).toBeGreaterThanOrEqual(2);
    expect([video.profile, video.level]).toEqual([66, 31]);
    // Opus in 20 ms packets
    expect(audio.packets).toBeGreaterThanOrEqual(130);
    expect(stream.removed).toBe(true);
  }, 20_000);

  it("keeps 60 fps at a 60 fps quality, at level 3.2", async () => {
    const { encoder, stream, output } = await play(QUALITIES["720p60"]!, fixture);
    const video = await measure(stream.producers.video!, 2000);
    await encoder.stop();
    output.remove();
    expect(video.fps()).toBeGreaterThan(57);
    expect(video.frames).toBeGreaterThanOrEqual(105);
    expect(video.level).toBe(32);
  }, 20_000);

  it("plays from a seek position in real time", async () => {
    const { encoder, output } = await play(QUALITIES["480p30"]!, fixture, { start: 20 });
    await Bun.sleep(2000);
    const elapsed = encoder.elapsed();
    await encoder.stop();
    output.remove();
    expect(elapsed).toBeGreaterThan(1);
    expect(elapsed).toBeLessThan(3.5);
  }, 20_000);

  it("ends by itself at the end of the file", async () => {
    const short = path.join(dir, "short.mkv");
    await run(["-i", fixture, "-t", "2", "-c", "copy", short]);
    const { encoder, output } = await play(QUALITIES["480p30"]!, short);
    expect((await encoder.exited).code).toBe(0);
    output.remove();
  }, 20_000);

  it("swaps to a new ffmpeg and new producers without losing the stream", async () => {
    const quality = QUALITIES["480p30"]!;
    const { voice, streams } = recordingVoice();
    const output = createOutput(voice, 1, "test");
    const runs: TEncoder[] = [];
    for (const start of [0, 10]) {
      const connection = await output.connect(h264Level(quality).profileLevelId);
      await new Promise<void>((resolve) => {
        runs.push(
          startEncoder({ ffmpeg, input: fixture, live: false, start, quality, video: connection.video, audio: connection.audio }, {
            started: () => {
              output.publish(connection, { title: "t" });
              resolve();
            },
          }),
        );
      });
      if (start === 0) await runs[0]!.stop();
    }
    expect(streams).toHaveLength(1);
    const video = await measure(streams[0]!.producers.video!, 1500);
    expect(video.frames).toBeGreaterThan(20);
    expect(video.keyframes).toBeGreaterThanOrEqual(1);
    await runs[1]!.stop();
    output.remove();
  }, 20_000);
});

describe("a livestream", () => {
  let server: ReturnType<typeof Bun.serve> | undefined;
  let source: ReturnType<typeof Bun.spawn> | undefined;

  afterAll(() => {
    source?.kill();
    void server?.stop(true);
  });

  it("is read from its HLS playlist in real time", async () => {
    const hls = path.join(dir, "hls");
    mkdirSync(hls);
    // a live playlist that keeps growing, like YouTube's
    source = Bun.spawn(
      [
        ffmpeg, "-hide_banner", "-loglevel", "error", "-re",
        "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
        "-c:v", "libx264", "-preset", "ultrafast", "-g", "30", "-c:a", "aac",
        "-f", "hls", "-hls_time", "1", "-hls_list_size", "6", "-hls_flags", "delete_segments",
        path.join(hls, "live.m3u8"),
      ],
      { stdout: "ignore", stderr: "ignore" },
    );
    server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => new Response(Bun.file(path.join(hls, path.basename(new URL(req.url).pathname)))) });
    for (let i = 0; i < 100 && !(await Bun.file(path.join(hls, "live.m3u8")).exists()); i++) await Bun.sleep(100);
    await Bun.sleep(3000);

    const { encoder, stream, output } = await play(QUALITIES["720p30"]!, `http://127.0.0.1:${server.port}/live.m3u8`, { live: true });
    const begun = encoder.elapsed();
    const video = await measure(stream.producers.video!, 3000);
    const elapsed = encoder.elapsed() - begun;
    await encoder.stop();
    output.remove();
    expect(video.frames).toBeGreaterThan(60);
    // real time: not rushing through the segments already out
    expect(elapsed).toBeGreaterThan(2);
    expect(elapsed).toBeLessThan(4);
  }, 30_000);
});

describe("the whole plugin", () => {
  const withPlugin = async (info: Parameters<typeof fakeYtDlp>[1], env: Record<string, string>, body: (host: ReturnType<typeof fakeHost>) => Promise<void>) => {
    Object.assign(process.env, env, { JOLLYVIDEO_YT_DLP: fakeYtDlp(dir, info, env), JOLLYVIDEO_FFMPEG: ffmpeg });
    const host = fakeHost({ router, dataPath: path.join(dir, `data-${crypto.randomUUID()}`) });
    try {
      await onLoad(host.ctx as never);
      await body(host);
    } catch (error) {
      console.log(host.logs.join("\n"));
      throw error;
    } finally {
      await onUnload();
      for (const key of [...Object.keys(env), "JOLLYVIDEO_YT_DLP", "JOLLYVIDEO_FFMPEG"]) delete process.env[key];
    }
  };
  const latest = (host: ReturnType<typeof fakeHost>) => host.pushes.at(-1)?.data as TPlayer | undefined;

  it("downloads a merged file with yt-dlp when there are no separate formats, and plays it", async () => {
    await withPlugin({ id: "aqz-KE-bpKQ", title: "Fixture", duration: 30, formats: [] }, { JV_FIXTURE: fixture }, async (host) => {
      await host.action("add", 1, 3, { query: "fixture" });
      expect(await until(() => latest(host)?.now?.state === "playing", 10_000)).toBe(true);
      expect(latest(host)!.now).toMatchObject({ title: "Fixture" });
      const producers = host.streams[0]!.options.producers as { audio: Producer; video: Producer };
      const video = await measure(producers.video, 1500);
      expect(video.frames).toBeGreaterThan(30);
      await host.command("watch-stop", 1, 3);
      expect(host.streams[0]!.removed).toBe(true);
    });
  }, 30_000);

  it("starts playing while video and audio still download, and ends by itself", async () => {
    // YouTube's separate formats: fragmented MP4 video, WebM audio
    const video = path.join(dir, "part-video.mp4");
    const audio = path.join(dir, "part-audio.webm");
    await run(["-i", fixture, "-t", "25", "-an", "-c:v", "copy", "-f", "mp4", "-movflags", "+dash+global_sidx", video]);
    await run(["-i", fixture, "-t", "25", "-vn", "-c:a", "copy", "-f", "webm", "-dash", "1", "-cues_to_front", "1", audio]);
    const videoSize = Bun.file(video).size;
    const info = {
      id: "aqz-KE-bpKQ",
      title: "Growing",
      duration: 25,
      formats: [
        { format_id: "v", ext: "mp4", vcodec: "avc1.64002a", acodec: "none", height: 1080, fps: 60, protocol: "https", filesize: videoSize },
        { format_id: "a", ext: "webm", vcodec: "none", acodec: "opus", abr: 128, protocol: "https", filesize: Bun.file(audio).size },
      ],
    };
    // the whole video takes 8 seconds to arrive
    await withPlugin(info, { JV_FIXTURE_VIDEO: video, JV_FIXTURE_AUDIO: audio, JV_RATE: String(Math.ceil(videoSize / 8)) }, async (host) => {
      await host.action("add", 1, 4, { query: "growing" });
      expect(await until(() => latest(host)?.now?.state === "playing", 15_000)).toBe(true);
      const playing = latest(host)!.now!;
      // 20 of 25 seconds were needed, not the whole file
      expect(playing.progress).toBeGreaterThan(0.75);
      expect(playing.progress).toBeLessThan(1);
      const producers = host.streams[0]!.options.producers as { audio: Producer; video: Producer };
      const [frames, sound] = await Promise.all([measure(producers.video, 2000), measure(producers.audio, 2000)]);
      expect(frames.frames).toBeGreaterThan(40);
      // the WebM's Opus, passed through: 20 ms packets
      expect(sound.packets).toBeGreaterThan(80);
      // plays to the end while the rest arrives, then takes the stream down
      expect(await until(() => host.streams[0]!.removed, 40_000)).toBe(true);
      expect(await until(() => latest(host)?.now === null, 2_000)).toBe(true);
      expect(latest(host)!.error).toBeNull();
    });
  }, 70_000);
});

describe("files still downloading", () => {
  it("keep the picture coming from an MP4 that grows while it plays from its start", async () => {
    // YouTube's H.264: fragmented MP4. Opened while it grows, ffmpeg used to read only what was there then,
    // and the picture stopped while the sound (WebM) went on
    const whole = { video: path.join(dir, "mp4-video.mp4"), audio: path.join(dir, "mp4-audio.webm") };
    await run(["-i", fixture, "-t", "25", "-an", "-c:v", "copy", "-f", "mp4", "-movflags", "+dash+global_sidx", whole.video]);
    await run(["-i", fixture, "-t", "25", "-vn", "-c:a", "copy", "-f", "webm", "-dash", "1", "-cues_to_front", "1", whole.audio]);
    const bytes = { video: await Bun.file(whole.video).bytes(), audio: await Bun.file(whole.audio).bytes() };
    const growing = { video: path.join(dir, "mp4-growing.mp4"), audio: path.join(dir, "mp4-growing.webm") };
    // about the first 5 of 25 seconds
    const cut = (data: Uint8Array) => Math.floor(data.length * 0.2);
    writeFileSync(growing.video, bytes.video.subarray(0, cut(bytes.video)));
    writeFileSync(growing.audio, bytes.audio.subarray(0, cut(bytes.audio)));
    let downloading = true;
    const { encoder, stream, output } = await play(QUALITIES["480p30"]!, growing, { follow: true, length: 26, growing: () => downloading });
    await Bun.sleep(1500);
    appendFileSync(growing.video, bytes.video.subarray(cut(bytes.video)));
    appendFileSync(growing.audio, bytes.audio.subarray(cut(bytes.audio)));
    downloading = false;
    // well past the first 5 seconds
    await until(() => encoder.elapsed() >= 7, 10_000);
    const video = await measure(stream.producers.video!, 3000);
    await encoder.stop();
    output.remove();
    expect(video.frames).toBeGreaterThan(60);
  }, 60_000);

  it("seek into them, wait at their end while they grow, and stop at the given length", async () => {
    // like YouTube's VP9 and Opus formats: WebM (Matroska here, for the H.264 fixture), each with its index up front
    const whole = { video: path.join(dir, "whole-video.mkv"), audio: path.join(dir, "whole-audio.webm") };
    await run(["-i", fixture, "-t", "25", "-an", "-c:v", "copy", "-f", "matroska", "-dash", "1", "-cues_to_front", "1", whole.video]);
    await run(["-i", fixture, "-t", "25", "-vn", "-c:a", "copy", "-f", "webm", "-dash", "1", "-cues_to_front", "1", whole.audio]);
    const bytes = { video: await Bun.file(whole.video).bytes(), audio: await Bun.file(whole.audio).bytes() };
    const growing = { video: path.join(dir, "growing-video.mkv"), audio: path.join(dir, "growing-audio.webm") };
    // the first 10 of 25 seconds
    const cut = (data: Uint8Array) => Math.floor(data.length * 0.4);
    writeFileSync(growing.video, bytes.video.subarray(0, cut(bytes.video)));
    writeFileSync(growing.audio, bytes.audio.subarray(0, cut(bytes.audio)));
    let downloading = true;

    const { encoder, stream, output } = await play(QUALITIES["480p30"]!, growing, { start: 5, follow: true, length: 7, growing: () => downloading });
    const video = await measure(stream.producers.video!, 1500);
    expect(video.frames).toBeGreaterThan(20);

    // runs out at about 5 seconds, close to its length of 7: it waits instead of ending there
    let last = -1;
    await until(() => {
      const moved = encoder.elapsed() !== last;
      last = encoder.elapsed();
      return !moved;
    }, 15_000, 1000);
    expect(encoder.elapsed()).toBeLessThan(6.5);
    const early = await Promise.race([encoder.exited.then(() => true), Bun.sleep(4000).then(() => false)]);
    expect(early).toBe(false);

    // the rest arrives: the picture goes on (ffmpeg's clock alone would also move with the sound), and it stops at 7 seconds by itself
    const after = await capture(router, stream.producers.video!);
    appendFileSync(growing.video, bytes.video.subarray(cut(bytes.video)));
    appendFileSync(growing.audio, bytes.audio.subarray(cut(bytes.audio)));
    downloading = false;
    const exit = await Promise.race([encoder.exited, Bun.sleep(8000).then(() => null)]);
    after.close();
    expect(after.frames).toBeGreaterThan(20);
    output.remove();
    expect(exit?.code).toBe(0);
    expect(encoder.elapsed()).toBeGreaterThanOrEqual(6.5);
  }, 60_000);
});
