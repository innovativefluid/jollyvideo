/**
 * What each voice channel plays, for the mark beside its name in everyone's
 * channel list. A channel's status reaches only the users who can see the
 * channel, so a private channel's titles stay inside it.
 */
import type { TChannelPush, TChannelStatus, TPlayer } from "../contract";

export type TNowPlayingDeps = {
  /** null: no such channel */
  isPrivate(channelId: number): Promise<boolean | null>;
  /** everyone who may see a private channel */
  viewers(channelId: number): Promise<number[]>;
  canView(userId: number, channelId: number): Promise<boolean>;
  toAll(push: TChannelPush): void;
  toUsers(userIds: number[], push: TChannelPush): void;
  onError(error: unknown): void;
};

export const statusOf = (player: TPlayer): TChannelStatus | null =>
  player.now ? { channelId: player.channelId, title: player.now.title, state: player.now.state } : null;

const same = (a: TChannelStatus | null, b: TChannelStatus | null) => a?.title === b?.title && a?.state === b?.state;

export class NowPlaying {
  private readonly statuses = new Map<number, TChannelStatus>();
  /** one delivery at a time per channel, so pushes arrive in order */
  private readonly sending = new Map<number, Promise<void>>();

  constructor(private readonly deps: TNowPlayingDeps) {}

  /** a channel's player changed or closed (null); only a real change goes out */
  update(channelId: number, status: TChannelStatus | null): void {
    if (same(this.statuses.get(channelId) ?? null, status)) return;
    if (status) this.statuses.set(channelId, status);
    else this.statuses.delete(channelId);
    const push: TChannelPush = { kind: "channel", channelId, status };
    const previous = this.sending.get(channelId) ?? Promise.resolve();
    const next = previous.then(() => this.deliver(channelId, push)).catch(this.deps.onError);
    this.sending.set(channelId, next);
    void next.then(() => {
      if (this.sending.get(channelId) === next) this.sending.delete(channelId);
    });
  }

  private async deliver(channelId: number, push: TChannelPush): Promise<void> {
    const isPrivate = await this.deps.isPrivate(channelId);
    if (isPrivate === null) return;
    if (!isPrivate) return this.deps.toAll(push);
    const viewers = await this.deps.viewers(channelId);
    if (viewers.length) this.deps.toUsers(viewers, push);
  }

  /** what the channels `userId` can see are playing */
  async visibleTo(userId: number): Promise<TChannelStatus[]> {
    const visible = await Promise.all(
      [...this.statuses.values()].map(async (status) => ((await this.deps.canView(userId, status.channelId)) ? status : null)),
    );
    return visible.filter((status): status is TChannelStatus => status !== null);
  }

  /** every channel stops playing, as when unloading */
  clear(): void {
    for (const channelId of [...this.statuses.keys()]) this.update(channelId, null);
  }

  /** waits for pushes still on their way, for tests and unloading */
  settled(): Promise<void> {
    return Promise.all(this.sending.values()).then(() => {});
  }
}
