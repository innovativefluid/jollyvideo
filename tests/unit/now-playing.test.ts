import { describe, expect, it } from "bun:test";
import type { TChannelPush, TChannelStatus } from "../../src/contract";
import { NowPlaying } from "../../src/server/now-playing";

const status = (channelId: number, title = "A", state: TChannelStatus["state"] = "playing"): TChannelStatus => ({ channelId, title, state });

const setup = (options: { slowPrivate?: boolean } = {}) => {
  const sent: { to: number[] | null; push: TChannelPush }[] = [];
  const errors: unknown[] = [];
  const nowPlaying = new NowPlaying({
    isPrivate: async (channelId) => {
      if (channelId === 0) return null;
      if (options.slowPrivate) await Bun.sleep(20);
      return channelId >= 100;
    },
    viewers: async () => [2, 3],
    canView: async (userId, channelId) => channelId > 0 && (channelId < 100 || userId === 2),
    toAll: (push) => sent.push({ to: null, push }),
    toUsers: (to, push) => sent.push({ to, push }),
    onError: (error) => errors.push(error),
  });
  return { nowPlaying, sent, errors };
};

describe("now playing", () => {
  it("sends only real changes", async () => {
    const { nowPlaying, sent } = setup();
    nowPlaying.update(5, status(5));
    nowPlaying.update(5, status(5));
    nowPlaying.update(5, status(5, "A", "paused"));
    nowPlaying.update(6, null);
    nowPlaying.update(5, null);
    await nowPlaying.settled();
    expect(sent.map(({ to, push }) => [to, push.status?.state ?? null])).toEqual([
      [null, "playing"],
      [null, "paused"],
      [null, null],
    ]);
  });

  it("keeps a private channel's pushes in order and among its viewers", async () => {
    const { nowPlaying, sent } = setup({ slowPrivate: true });
    nowPlaying.update(100, status(100, "first"));
    nowPlaying.update(100, status(100, "second"));
    nowPlaying.update(100, null);
    await nowPlaying.settled();
    expect(sent.map(({ to, push }) => [to, push.status?.title ?? null])).toEqual([
      [[2, 3], "first"],
      [[2, 3], "second"],
      [[2, 3], null],
    ]);
  });

  it("lists what each user may see, and sends nothing for a channel that is gone", async () => {
    const { nowPlaying, sent } = setup();
    nowPlaying.update(5, status(5));
    nowPlaying.update(100, status(100));
    nowPlaying.update(0, status(0));
    await nowPlaying.settled();
    expect(sent.map(({ push }) => push.channelId)).toEqual([5, 100]);
    expect((await nowPlaying.visibleTo(1)).map((each) => each.channelId)).toEqual([5]);
    expect((await nowPlaying.visibleTo(2)).map((each) => each.channelId)).toEqual([5, 100]);
    nowPlaying.clear();
    await nowPlaying.settled();
    expect(await nowPlaying.visibleTo(2)).toEqual([]);
  });
});
