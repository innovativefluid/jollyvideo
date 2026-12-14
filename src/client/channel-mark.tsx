/** Popcorn beside a voice channel's name while it plays a video; the title shows on hover. */
import { Popcorn } from "lucide-react";
import { useChannelStatus } from "./channels";
import { cls } from "./classes";
import { t } from "./text";

const LABEL = { playing: "ui.nowPlaying", paused: "ui.nowPaused", loading: "ui.nowLoading" } as const;

export const ChannelMark = ({ channelId }: { channelId: number }) => {
  const status = useChannelStatus(channelId);
  if (!status) return null;
  const label = t(LABEL[status.state], { title: status.title });
  const playing = status.state === "playing";
  return (
    <span className={playing ? cls.channelMark : cls.channelMarkIdle} role="img" title={label} aria-label={label}>
      <Popcorn className={cls.channelMarkIcon} />
    </span>
  );
};
