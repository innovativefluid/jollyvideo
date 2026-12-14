/**
 * What each voice channel the user can see is playing: asked for once, then
 * kept current by the server's channel pushes.
 */
import { useSyncExternalStore } from "react";
import { PLUGIN_ID, type TChannelStatus } from "../contract";
import { onPush } from "./pushes";

let statuses = new Map<number, TChannelStatus>();
const listeners = new Set<() => void>();
let started = false;

const changed = (next: Map<number, TChannelStatus>) => {
  statuses = next;
  for (const listener of listeners) listener();
};

const take = (channelId: number, status: TChannelStatus | null) => {
  const next = new Map(statuses);
  if (status) next.set(channelId, status);
  else next.delete(channelId);
  changed(next);
};

const start = () => {
  if (started) return;
  started = true;
  // pushes that arrive while the list loads are newer than it
  const pushed = new Set<number>();
  onPush((push) => {
    if (!("kind" in push) || push.kind !== "channel") return;
    pushed.add(push.channelId);
    take(push.channelId, push.status);
  });
  window.__SHARKORD_STORE__.actions.executePluginAction<TChannelStatus[]>(PLUGIN_ID, "playing").then(
    (list) => {
      const next = new Map(statuses);
      for (const status of Array.isArray(list) ? list : []) if (!pushed.has(status.channelId)) next.set(status.channelId, status);
      changed(next);
    },
    () => {
      // no marks until the next push
    },
  );
};

const subscribe = (listener: () => void) => {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** what `channelId` plays, or null; re-renders only that channel's mark */
export const useChannelStatus = (channelId: number): TChannelStatus | null =>
  useSyncExternalStore(subscribe, () => statuses.get(channelId) ?? null);

/** for tests */
export const resetChannels = (): void => {
  statuses = new Map();
  listeners.clear();
  started = false;
};
