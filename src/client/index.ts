/** Jollyvideo's client half: a button in the voice controls, and a mark beside channels that play a video. */
import { ChannelMark } from "./channel-mark";
import { VoiceButton } from "./voice-button";

export const components = {
  voice_controls: [VoiceButton],
  channel_list_item: [ChannelMark],
};
