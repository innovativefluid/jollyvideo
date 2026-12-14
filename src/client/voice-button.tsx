/** The button beside the camera and screen share buttons, and the panel it opens. */
import { Popcorn } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cls } from "./classes";
import { Panel } from "./panel";
import { getView, start, subscribe } from "./store";
import { t } from "./text";

export const VoiceButton = () => {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useEffect(start, []);

  // in a channel the admin left out, the button shows only while something still plays there
  const view = useSyncExternalStore(subscribe, getView);
  if (!view.allowed && !view.player?.now && !view.player?.queue.length) return null;

  return (
    <>
      <button
        ref={button}
        type="button"
        className={cls.trigger}
        title={t("ui.watch")}
        aria-label={t("ui.watch")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Popcorn className={cls.icon} />
      </button>
      {open && <Panel anchor={button} onClose={close} />}
    </>
  );
};
