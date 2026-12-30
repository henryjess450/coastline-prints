import "server-only";
import { Readable } from "node:stream";
import { Client as FtpClient } from "basic-ftp";
import mqtt, { type MqttClient } from "mqtt";

/*
 * Talks to a Bambu Lab printer on the home network (LAN mode): live status
 * and the AMS over MQTT (port 8883), files over FTPS (port 990).
 *
 * The printer needs "LAN Only" and "Developer Mode" switched on (printer
 * screen > Settings > LAN Only Mode), or newer firmware refuses outside
 * control. Settings per printer id in .env, e.g. for "a1-mini":
 *   BAMBU_A1_MINI_HOST=10.0.0.60
 *   BAMBU_A1_MINI_SERIAL=0309DA...       (printer screen > Settings > Device)
 *   BAMBU_A1_MINI_CODE=12345678          (the LAN access code)
 */

export type AmsSlot = {
  /** What ams_mapping uses: ams * 4 + tray, or 254 for the spool on the side. */
  index: number;
  label: string;
  type: string;
  /** "#RRGGBB", or null for an empty slot. */
  color: string | null;
  name: string;
  /** Percent left, when the AMS can tell (-1 or missing otherwise). */
  remain: number | null;
  empty: boolean;
};

export type PrinterLive = {
  configured: boolean;
  online: boolean;
  /** IDLE, PREPARE, RUNNING, PAUSE, FINISH, FAILED, or "" before the first report. */
  state: string;
  percent: number;
  remainingMin: number;
  job: string;
  slots: AmsSlot[];
  /** The slot loaded in the nozzle right now, if any. */
  loaded: number | null;
  /** The printer's own error code while printing, like "0700-2000" (null when fine). */
  printError: string | null;
  error: string | null;
  updatedAt: number;
};

type Settings = { host: string; serial: string; code: string };

export function bambuSettings(printerId: string): Settings | null {
  const k = `BAMBU_${printerId.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
  const host = process.env[`${k}_HOST`];
  const serial = process.env[`${k}_SERIAL`];
  const code = process.env[`${k}_CODE`];
  return host && serial && code ? { host, serial, code } : null;
}

type Conn = { client: MqttClient; report: Record<string, unknown>; lastMsg: number; error: string | null; seq: number };
const g = globalThis as unknown as { __bambu?: Map<string, Conn> };
const conns = (g.__bambu ??= new Map());

/** Opens (once) the MQTT connection and asks for a full status report. */
function connect(printerId: string): Conn | null {
  const s = bambuSettings(printerId);
  if (!s) return null;
  const have = conns.get(printerId);
  if (have) return have;
  const client = mqtt.connect(`mqtts://${s.host}:8883`, {
    username: "bblp",
    password: s.code,
    // The printer's certificate is self-signed.
    rejectUnauthorized: false,
    reconnectPeriod: 10_000,
    connectTimeout: 8_000,
    clientId: `coastline-${Math.random().toString(16).slice(2, 10)}`,
  });
  const conn: Conn = { client, report: {}, lastMsg: 0, error: null, seq: 1 };
  conns.set(printerId, conn);
  client.on("connect", () => {
    conn.error = null;
    client.subscribe(`device/${s.serial}/report`);
    publish(conn, s.serial, { pushing: { sequence_id: String(conn.seq++), command: "pushall", version: 1, push_target: 1 } });
  });
  client.on("message", (_t, buf) => {
    try {
      const msg = JSON.parse(buf.toString()) as { print?: Record<string, unknown> };
      if (msg.print) {
        // The A1 sends a full report after "pushall", then only what changed.
        merge(conn.report, msg.print);
        conn.lastMsg = Date.now();
      }
    } catch {
      /* ignore anything that isn't JSON */
    }
  });
  client.on("error", (err) => (conn.error = err.message.includes("Not authorized") ? "The printer refused the access code. Check BAMBU_..._CODE and that Developer Mode is on." : err.message));
  client.on("offline", () => (conn.error ??= "Can't reach the printer on the network."));
  return conn;
}

function merge(into: Record<string, unknown>, from: Record<string, unknown>) {
  for (const [k, v] of Object.entries(from)) {
    const cur = into[k];
    if (v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" && !Array.isArray(cur)) merge(cur as Record<string, unknown>, v as Record<string, unknown>);
    else into[k] = v;
  }
}

function publish(conn: Conn, serial: string, payload: unknown) {
  conn.client.publish(`device/${serial}/request`, JSON.stringify(payload));
}

const hex = (c: unknown) => (typeof c === "string" && c.length >= 6 && !/^0{8}$/.test(c) ? `#${c.slice(0, 6).toUpperCase()}` : null);

/** The latest status (connects on first use). Waits up to `waitMs` for the first report. */
export async function printerLive(printerId: string, waitMs = 2500): Promise<PrinterLive> {
  const conn = connect(printerId);
  if (!conn) return { configured: false, online: false, state: "", percent: 0, remainingMin: 0, job: "", slots: [], loaded: null, printError: null, error: null, updatedAt: 0 };
  const until = Date.now() + waitMs;
  while (!conn.lastMsg && Date.now() < until && !conn.error) await new Promise((r) => setTimeout(r, 150));
  const r = conn.report as {
    gcode_state?: string;
    mc_percent?: number;
    mc_remaining_time?: number;
    subtask_name?: string;
    print_error?: number;
    ams?: { ams?: { id: string; tray?: { id: string; tray_type?: string; tray_color?: string; tray_sub_brands?: string; remain?: number }[] }[]; tray_now?: string };
    vt_tray?: { tray_type?: string; tray_color?: string; tray_sub_brands?: string };
  };
  const slots: AmsSlot[] = [];
  for (const unit of r.ams?.ams ?? []) {
    for (const t of unit.tray ?? []) {
      const index = Number(unit.id) * 4 + Number(t.id);
      const empty = !t.tray_type;
      slots.push({ index, label: `Slot ${index + 1}`, type: t.tray_type ?? "", color: empty ? null : hex(t.tray_color), name: t.tray_sub_brands || t.tray_type || "Empty", remain: typeof t.remain === "number" && t.remain >= 0 ? t.remain : null, empty });
    }
  }
  if (r.vt_tray?.tray_type) slots.push({ index: 254, label: "Side spool", type: r.vt_tray.tray_type, color: hex(r.vt_tray.tray_color), name: r.vt_tray.tray_sub_brands || r.vt_tray.tray_type, remain: null, empty: false });
  const now = Number(r.ams?.tray_now);
  const fresh = Date.now() - conn.lastMsg < 60_000;
  return {
    configured: true,
    online: conn.client.connected && fresh,
    state: r.gcode_state ?? "",
    percent: r.mc_percent ?? 0,
    remainingMin: r.mc_remaining_time ?? 0,
    job: r.subtask_name ?? "",
    slots: slots.sort((a, b) => a.index - b.index),
    loaded: Number.isFinite(now) && now !== 255 ? now : null,
    printError: r.print_error ? r.print_error.toString(16).toUpperCase().padStart(8, "0").replace(/^(.{4})/, "$1-") : null,
    error: conn.client.connected ? null : conn.error,
    updatedAt: conn.lastMsg,
  };
}

/** Free to take a new print: nothing running, paused or warming up. */
export const isIdle = (live: PrinterLive) => live.online && ["IDLE", "FINISH", "FAILED", ""].includes(live.state);

/** Copies a sliced file onto the printer's SD card. */
/** Files the site sends are named cp-<job id>.gcode.3mf, so cleanup never touches anything else on the printer. */
export const SITE_FILE = /^cp-[a-z0-9]+\.gcode\.3mf$/i;

/**
 * Deletes the site's print files from the printer's storage once they're done with.
 * `keep` are files still needed (a print that's running or about to start).
 * Missing files are fine. Returns how many were removed.
 */
export async function removeFromPrinter(printerId: string, opts: { names?: string[]; sweep?: boolean; keep?: string[] } = {}) {
  const s = bambuSettings(printerId);
  if (!s) return 0;
  const ftp = new FtpClient(30_000);
  try {
    await ftp.access({ host: s.host, port: 990, user: "bblp", password: s.code, secure: "implicit", secureOptions: { rejectUnauthorized: false } });
    const listed = opts.sweep ? (await ftp.list("/")).map((f) => f.name) : [];
    const targets = [...new Set([...(opts.names ?? []), ...listed])].filter((n) => SITE_FILE.test(n) && !opts.keep?.includes(n));
    let removed = 0;
    for (const name of targets) {
      try {
        await ftp.remove(`/${name}`);
        removed++;
      } catch {
        /* already gone */
      }
    }
    return removed;
  } finally {
    ftp.close();
  }
}

export function uploadTimeoutMs(bytes: number) {
  return Math.max(120_000, Math.ceil(bytes / 50_000) * 1000);
}

/** How far each file being sent has got (0 to 1), by its name on the printer. */
const sending = new Map<string, number>();
export const sentSoFar = (name: string) => sending.get(name) ?? null;

/** Small pieces, so the count of what's been sent is what the printer has really taken. */
function* pieces(bytes: Uint8Array, size = 32 * 1024) {
  for (let i = 0; i < bytes.byteLength; i += size) yield Buffer.from(bytes.subarray(i, i + size));
}

export async function uploadToPrinter(printerId: string, name: string, bytes: Uint8Array) {
  const s = bambuSettings(printerId);
  if (!s) throw new Error("This printer isn't connected yet (see PRINTING.md).");
  // The printer takes files at about 170 KB/s and goes quiet until the last byte is written, so a 15 MB
  // lamp takes ~90 s with no reply. Allow 50 KB/s, and never less than two minutes.
  const ftp = new FtpClient(uploadTimeoutMs(bytes.byteLength));
  try {
    await ftp.access({ host: s.host, port: 990, user: "bblp", password: s.code, secure: "implicit", secureOptions: { rejectUnauthorized: false } });
    ftp.trackProgress((i) => sending.set(name, Math.min(1, i.bytes / bytes.byteLength)));
    await ftp.uploadFrom(Readable.from(pieces(bytes), { objectMode: false }), `/${name}`);
  } catch (err) {
    if (err instanceof Error && err.message.includes("Timeout")) throw new Error(`The printer stopped answering while the file was sent (${(bytes.byteLength / 1e6).toFixed(1)} MB). Check it's on Wi-Fi and try again.`);
    throw err;
  } finally {
    ftp.trackProgress();
    sending.delete(name);
    ftp.close();
  }
}

/**
 * Starts a file already on the SD card. `amsMapping[i]` is the slot for the
 * file's filament i+1 (see AmsSlot.index).
 */
export async function startOnPrinter(printerId: string, opts: { name: string; plate: number; amsMapping: number[]; title: string }) {
  const s = bambuSettings(printerId);
  const conn = connect(printerId);
  if (!s || !conn) throw new Error("This printer isn't connected yet (see PRINTING.md).");
  if (!conn.client.connected) throw new Error(conn.error ?? "The printer is offline.");
  const useAms = opts.amsMapping.some((i) => i !== 254);
  const url = process.env.BAMBU_FILE_URL_STYLE === "ftp" ? `ftp:///${opts.name}` : `file:///sdcard/${opts.name}`;
  publish(conn, s.serial, {
    print: {
      sequence_id: String(conn.seq++),
      command: "project_file",
      param: `Metadata/plate_${opts.plate}.gcode`,
      url,
      subtask_name: opts.title,
      md5: "",
      project_id: "0",
      profile_id: "0",
      task_id: "0",
      subtask_id: "0",
      bed_type: "auto",
      // No calibrating before each print: it uses the bed map the printer saved last time (both
      // spellings, since firmwares differ). Run Calibration on the printer after moving it or changing the nozzle.
      bed_leveling: false,
      bed_levelling: false,
      flow_cali: false,
      vibration_cali: false,
      layer_inspect: false,
      timelapse: false,
      use_ams: useAms,
      ams_mapping: useAms ? opts.amsMapping : [],
    },
  });
}

export async function controlPrinter(printerId: string, command: "pause" | "resume" | "stop") {
  const s = bambuSettings(printerId);
  const conn = connect(printerId);
  if (!s || !conn?.client.connected) throw new Error("The printer is offline.");
  publish(conn, s.serial, { print: { sequence_id: String(conn.seq++), command, param: "" } });
}

/** Generic filament profiles the printer knows, with the nozzle range it shows for each. */
export const AMS_MATERIALS: Record<string, { idx: string; min: number; max: number }> = {
  PLA: { idx: "GFL99", min: 190, max: 230 },
  PETG: { idx: "GFG99", min: 220, max: 260 },
  "PLA-CF": { idx: "GFL98", min: 210, max: 240 },
  TPU: { idx: "GFU99", min: 200, max: 250 },
  ABS: { idx: "GFB99", min: 240, max: 270 },
  ASA: { idx: "GFB98", min: 240, max: 270 },
};

/**
 * Tells the printer what's in an AMS slot (material + colour), same as editing
 * the slot on the printer's screen. `index` is AmsSlot.index (254 = side spool).
 */
export async function setAmsSlot(printerId: string, opts: { index: number; type: string; color: string }) {
  const s = bambuSettings(printerId);
  const conn = connect(printerId);
  if (!s || !conn?.client.connected) throw new Error("The printer is offline.");
  const m = AMS_MATERIALS[opts.type];
  if (!m) throw new Error(`Unknown material ${opts.type}.`);
  if (!/^#[0-9a-f]{6}$/i.test(opts.color)) throw new Error("Pick a colour.");
  const side = opts.index === 254;
  publish(conn, s.serial, {
    print: {
      sequence_id: String(conn.seq++),
      command: "ams_filament_setting",
      ams_id: side ? 255 : Math.floor(opts.index / 4),
      tray_id: side ? 254 : opts.index % 4,
      tray_info_idx: m.idx,
      tray_color: `${opts.color.slice(1).toUpperCase()}FF`,
      nozzle_temp_min: m.min,
      nozzle_temp_max: m.max,
      tray_type: opts.type,
    },
  });
  // Ask for a fresh report so the dashboard shows the change straight away.
  publish(conn, s.serial, { pushing: { sequence_id: String(conn.seq++), command: "pushall", version: 1, push_target: 1 } });
}
