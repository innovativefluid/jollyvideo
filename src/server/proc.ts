/** Small helpers around child processes. */

type TRunResult = { code: number; stdout: string; stderr: string };

export type TRunOptions = {
  env?: Record<string, string | undefined>;
  cwd?: string;
  /** after a polite stop, how long a stopped program gets before it is killed */
  graceMs?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** called for every stdout line; stdout is then not collected */
  onLine?: (line: string) => void;
};

/**
 * What the programs we start get to see of the server's environment: enough to
 * run and to reach the internet, not Sharkord's secrets.
 */
const PASSED_ENV = /^(PATH|PATHEXT|HOME|USER|LOGNAME|LANG|LANGUAGE|LC_\w+|TZ|XDG_\w+|SYSTEMROOT|WINDIR|COMSPEC|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|SSL_CERT_FILE|SSL_CERT_DIR|REQUESTS_CA_BUNDLE|CURL_CA_BUNDLE|(HTTPS?|ALL|NO)_PROXY)$/i;

export const passedEnv = (from: Record<string, string | undefined> = process.env): Record<string, string> =>
  Object.fromEntries(Object.entries(from).filter((entry): entry is [string, string] => entry[1] !== undefined && PASSED_ENV.test(entry[0])));

/** yt-dlp's info JSON is one line, and with every format and caption listed it can run to megabytes */
const MAX_COLLECTED = 32 * 1024 * 1024;
const MAX_LINE = 1024 * 1024;
const STDERR_TAIL = 4096;

/** calls `onLine` for every line of a byte stream; a line longer than `maxLine` is dropped */
export const readLines = async (stream: ReadableStream<Uint8Array>, onLine: (line: string) => void, maxLine = MAX_LINE): Promise<void> => {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of stream) {
    rest += decoder.decode(chunk, { stream: true });
    let end = rest.search(/[\r\n]/);
    while (end !== -1) {
      const line = rest.slice(0, end);
      rest = rest.slice(end + 1);
      if (line) onLine(line);
      end = rest.search(/[\r\n]/);
    }
    if (rest.length > maxLine) rest = "";
  }
  rest += decoder.decode();
  if (rest) onLine(rest);
};

/** all of a stream as text, up to `max` characters */
const collect = async (stream: ReadableStream<Uint8Array>, max = MAX_COLLECTED): Promise<string> => {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of stream) {
    if (text.length < max) text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
};

/** keeps the end of a stream, which is where programs put their errors */
export const tail = async (stream: ReadableStream<Uint8Array>, size = STDERR_TAIL): Promise<string> => {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of stream) {
    text = (text + decoder.decode(chunk, { stream: true })).slice(-size);
  }
  return (text + decoder.decode()).slice(-size);
};

const signalGroup = (pid: number, signal: NodeJS.Signals) => {
  try {
    // spawned detached, so the child leads its own process group
    process.kill(-pid, signal);
  } catch {
    // already gone
  }
};

/**
 * Stops a process and everything it started. yt-dlp's release builds are
 * PyInstaller programs, a launcher that runs the real yt-dlp as a child: a
 * stop that reaches only the launcher leaves the download going. They are
 * asked first, since a killed launcher leaves its unpacked copy (80 MB) in the
 * temp folder; whatever is still there after `graceMs` is killed.
 */
const killTree = (child: { pid: number; kill(signal?: number | NodeJS.Signals): void }, graceMs = 2_000): void => {
  if (process.platform === "win32") {
    try {
      Bun.spawn(["taskkill", "/pid", String(child.pid), "/T", "/F"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    } catch {
      // already gone
    }
    return;
  }
  signalGroup(child.pid, "SIGTERM");
  setTimeout(() => signalGroup(child.pid, "SIGKILL"), graceMs).unref?.();
};

/** runs a program to its end; never throws for a non-zero exit, only for one that cannot start or is aborted */
export const run = async (cmd: string[], options: TRunOptions = {}): Promise<TRunResult> => {
  options.signal?.throwIfAborted();
  const child = Bun.spawn(cmd, {
    env: options.env ?? process.env,
    cwd: options.cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    detached: process.platform !== "win32",
  });
  const kill = () => killTree(child, options.graceMs);
  options.signal?.addEventListener("abort", kill, { once: true });
  const timer = options.timeoutMs ? setTimeout(kill, options.timeoutMs) : undefined;
  try {
    const stdout = options.onLine ? readLines(child.stdout, options.onLine).then(() => "") : collect(child.stdout);
    const [out, stderr, code] = await Promise.all([stdout, tail(child.stderr), child.exited]);
    options.signal?.throwIfAborted();
    return { code, stdout: out, stderr };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", kill);
  }
};

/**
 * At most `size` tasks at a time; the rest wait their turn, urgent ones
 * first. `urgent` can be a function, asked when a place frees up, so a task
 * that became urgent while it waited goes ahead. A task whose signal aborts
 * while it waits never starts.
 */
export const limiter = (size: number) => {
  let active = 0;
  const waiting: { go(): void; urgent(): boolean }[] = [];
  // a finished task hands its place straight to the next one
  const release = () => {
    const urgent = waiting.findIndex((entry) => entry.urgent());
    const [next] = waiting.splice(urgent === -1 ? 0 : urgent, 1);
    if (next) next.go();
    else active--;
  };
  return async <T>(task: () => Promise<T>, signal?: AbortSignal, urgent: boolean | (() => boolean) = false): Promise<T> => {
    signal?.throwIfAborted();
    if (active < size) {
      active++;
    } else {
      await new Promise<void>((resolve, reject) => {
        const entry = {
          go: () => {
            signal?.removeEventListener("abort", cancel);
            resolve();
          },
          urgent: typeof urgent === "function" ? urgent : () => urgent,
        };
        const cancel = () => {
          waiting.splice(waiting.indexOf(entry), 1);
          reject(signal?.reason ?? new Error("aborted"));
        };
        waiting.push(entry);
        signal?.addEventListener("abort", cancel, { once: true });
      });
    }
    try {
      return await task();
    } finally {
      release();
    }
  };
};
