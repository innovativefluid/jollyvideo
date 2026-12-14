/** The server's pushes, from one subscription for the whole client half. */
import type {} from "@sharkord/plugin-sdk/client";
import { PLUGIN_ID, type TJollyvideo } from "../contract";

type TPush = TJollyvideo["push"];

const listeners = new Set<(push: TPush) => void>();
let listening = false;

export const onPush = (listener: (push: TPush) => void): (() => void) => {
  listeners.add(listener);
  if (!listening) {
    listening = true;
    window.__SHARKORD_STORE__.actions.onPush(PLUGIN_ID, (data) => {
      if (!data || typeof data !== "object") return;
      for (const each of listeners) each(data as TPush);
    });
  }
  return () => listeners.delete(listener);
};

/** for tests */
export const resetPushes = (): void => {
  listeners.clear();
  listening = false;
};
