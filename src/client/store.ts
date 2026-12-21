/**
 * The player of the voice channel the user is in, kept current from the
 * server's pushes. One store for the page, started by the first component.
 */
import type {} from "@sharkord/plugin-sdk/client";
import { PLUGIN_ID, type TControl, type TJollyvideo, type TPlayer, type TViewer } from "../contract";
import { onPush } from "./pushes";
import type { TMessage } from "../i18n";
import { errorMessage } from "./text";

type TActions = TJollyvideo["actions"];

type TView = {
  channelId: number | undefined;
  player: TPlayer | null;
  canModerate: boolean;
  /** videos can be added in this channel */
  allowed: boolean;
  /** `performance.now()` when `player` arrived, for counting the position up */
  receivedAt: number;
  /** an action is on its way */
  busy: boolean;
  /** why the user's last action failed */
  failure: TMessage | null;
};

const FAILURE_SHOWN_MS = 6_000;

const EMPTY: TView = { channelId: undefined, player: null, canModerate: false, allowed: true, receivedAt: 0, busy: false, failure: null };
let view: TView = EMPTY;
const listeners = new Set<() => void>();
let started = false;
let failureTimer: ReturnType<typeof setTimeout> | undefined;
/** actions on their way */
let pending = 0;

const host = () => window.__SHARKORD_STORE__;

const set = (next: Partial<TView>) => {
  view = { ...view, ...next };
  for (const listener of listeners) listener();
};

/** for this channel, and not older than what is shown: pushes and answers can cross */
const current = (player: TPlayer) => player.channelId === view.channelId && player.rev >= (view.player?.rev ?? -1);

const takePlayer = (player: TPlayer) => {
  if (current(player)) set({ player, receivedAt: performance.now() });
};

const takeViewer = (viewer: TViewer | null) => {
  if (!viewer || viewer.player.channelId !== view.channelId) return;
  const rights = { canModerate: viewer.canModerate, allowed: viewer.allowed };
  set(current(viewer.player) ? { player: viewer.player, ...rights, receivedAt: performance.now() } : rights);
};

const call = <K extends keyof TActions>(name: K, payload?: TActions[K]["payload"]): Promise<TActions[K]["response"]> =>
  host().actions.executePluginAction<TActions[K]["response"]>(PLUGIN_ID, name, payload);

const fail = (error: unknown) => {
  clearTimeout(failureTimer);
  set({ failure: errorMessage(error) });
  failureTimer = setTimeout(() => set({ failure: null }), FAILURE_SHOWN_MS);
};

export const refresh = async (): Promise<void> => {
  try {
    takeViewer(await call("state"));
  } catch {
    // the next push or channel change tries again
  }
};

const follow = () => {
  const channelId = host().getState().currentVoiceChannelId;
  if (channelId === view.channelId) return;
  set({ channelId, player: null, canModerate: false, allowed: true, failure: null });
  if (channelId !== undefined) void refresh();
};

/** starts listening once; components call it on mount */
export const start = (): void => {
  if (started) return;
  started = true;
  onPush((data) => {
    if (!("kind" in data)) takePlayer(data);
  });
  host().subscribe(follow);
  follow();
};

export const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getView = (): TView => view;

const run = async (send: () => Promise<TViewer>): Promise<boolean> => {
  set({ busy: ++pending > 0 });
  try {
    takeViewer(await send());
    clearTimeout(failureTimer);
    set({ failure: null });
    return true;
  } catch (error) {
    fail(error);
    return false;
  } finally {
    set({ busy: --pending > 0 });
  }
};

export const add = (query: string): Promise<boolean> => run(() => call("add", { query }));

/** a seek shows at once: the bar would jump back until the server answers */
const showSeek = (position: number) => {
  const player = view.player;
  if (!player?.now) return;
  const state = player.now.state === "paused" ? "paused" : "loading";
  set({ player: { ...player, now: { ...player.now, position, state } }, receivedAt: performance.now() });
};

export const control = async (op: TControl): Promise<boolean> => {
  if (op.op === "seek") showSeek(op.position);
  const done = await run(() => call("control", op));
  // refused: back to where the server has it
  if (!done && op.op === "seek") void refresh();
  return done;
};

/** where the video is now: the last known position, counted up while it plays */
export const positionOf = (current: TView, now = performance.now()): number => {
  const playing = current.player?.now;
  if (!playing) return 0;
  if (playing.state !== "playing") return playing.position;
  const position = playing.position + (now - current.receivedAt) / 1000;
  return playing.duration > 0 ? Math.min(position, playing.duration) : position;
};

/** for tests */
export const reset = (): void => {
  started = false;
  pending = 0;
  clearTimeout(failureTimer);
  listeners.clear();
  view = EMPTY;
};
