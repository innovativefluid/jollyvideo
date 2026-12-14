export type TDiskMetrics = {
    totalSpace: number;
    usedSpace: number;
    freeSpace: number;
    sharkordUsedSpace: number;
};
export type TPluginStorageUsage = {
    pluginId: string;
    fileCount: number;
    usedSpace: number;
    installed: boolean;
};
export declare enum MetricsRange {
    FIVE_MINUTES = "5m",
    FIFTEEN_MINUTES = "15m",
    ONE_HOUR = "1h",
    SIX_HOURS = "6h",
    TWENTY_FOUR_HOURS = "24h",
    SEVEN_DAYS = "7d",
    THIRTY_DAYS = "30d"
}
export declare const METRICS_RANGE_MS: Record<MetricsRange, number>;
export declare const METRICS_SAMPLE_INTERVAL_MS = 5000;
export declare const METRICS_MEMORY_RANGE_MS: number;
export declare const METRICS_ROLLUP_INTERVAL_MS = 60000;
export type TMetricsSample = {
    timestamp: number;
    cpu: number;
    memory: number;
    systemCpu: number;
    systemMemoryUsed: number;
    systemMemoryTotal: number;
    workerCpu: number | null;
    workerMemory: number | null;
    voiceRx: number | null;
    voiceTx: number | null;
    onlineUsers: number;
    voiceUsers: number;
    voiceProducers: number;
    voiceConsumers: number;
    eventLoopLag: number;
};
