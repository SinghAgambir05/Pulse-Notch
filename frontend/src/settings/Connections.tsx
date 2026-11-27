import { FolderPlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Bridge } from "../bridge/bridge";
import type { AppState, Config, ConnectionStatus } from "../bridge/types";
import { Row, Switch } from "./Settings";

type Patch = <K extends keyof Config>(key: K, value: Partial<Config[K]>, debounce?: boolean) => void;
const NAMES = { claude: "Claude Code", codex: "Codex CLI" } as const;

/** One agent tool: status, then Connect/Disconnect with a preview of the exact file change first. */
function ToolRow({ s, bridge, refresh }: { s: ConnectionStatus; bridge: Bridge; refresh: () => void }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const want = !s.connected;
  const status = !s.installed ? "Not found on this PC" : s.connected ? "Connected" : "Not connected";
  return (
    <div className="py-3" data-testid={`conn-${s.tool}`}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-ink-0">{NAMES[s.tool]}</p>
          <p className="mt-0.5 text-xs text-ink-2">
            <span className={s.connected ? "text-ok" : ""}>{status}</span>
            {s.note ? ` · ${s.note}` : s.tool === "claude" ? " · Alerts when it finishes a reply or needs your permission." : " · Alerts when a turn finishes."}
          </p>
        </div>
        <button
          className={`pressable h-8 shrink-0 rounded-control border-0 px-3 text-xs ${want ? "bg-accent text-accent-ink" : "bg-surface-2 text-ink-0 hover:bg-hover"}`}
          disabled={!s.installed}
          onClick={async () => {
            setResult(null);
            setPreview(await bridge.native.ConnectionPreview(s.tool, want));
          }}
          data-testid={`conn-${s.tool}-toggle`}
        >
          {want ? "Connect" : "Disconnect"}
        </button>
      </div>
      {preview && (
        <div className="mt-2 rounded-[var(--radius-row)] bg-surface-2 p-3" role="dialog" aria-label={`Confirm ${want ? "connecting" : "disconnecting"} ${NAMES[s.tool]}`}>
          <pre className="whitespace-pre-wrap text-2xs leading-[var(--leading-body)] text-ink-1">{preview}</pre>
          <div className="mt-2 flex justify-end gap-2">
            <button className="pressable h-7 rounded-control border-0 bg-transparent px-3 text-xs text-ink-1 hover:bg-hover" onClick={() => setPreview(null)}>
              Cancel
            </button>
            <button
              className="pressable h-7 rounded-control border-0 bg-accent px-3 text-xs text-accent-ink"
              onClick={async () => {
                setResult(await bridge.native.ConnectionApply(s.tool, want));
                setPreview(null);
                refresh();
              }}
              data-testid={`conn-${s.tool}-confirm`}
            >
              {want ? "Change the file" : "Remove"}
            </button>
          </div>
        </div>
      )}
      {result && <p className="mt-2 text-xs text-ink-1" role="status">{result}</p>}
    </div>
  );
}

export function Connections({ draft, state, bridge, patch }: { draft: Config; state: AppState; bridge: Bridge; patch: Patch }) {
  const [tools, setTools] = useState<ConnectionStatus[]>([]);
  const refresh = () => void bridge.native.ConnectionStatus().then((j) => setTools(JSON.parse(j) as ConnectionStatus[]));
  useEffect(refresh, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  const a = draft.alerts;
  return (
    <>
      <Row title="Alerts on the island" hint="When agents finish, apps need you, or downloads complete, the island slides out to tell you.">
        <Switch label="Alerts on the island" checked={a.enabled} onChange={(v) => patch("alerts", { enabled: v })} testId="alerts-switch" />
      </Row>
      {tools.map((t) => <ToolRow key={t.tool} s={t} bridge={bridge} refresh={refresh} />)}
      <Row title="Apps asking for attention" hint="Any app that flashes its taskbar button (Claude, Antigravity, chat apps, installers) shows up, with a click to bring it forward.">
        <Switch label="Apps asking for attention" checked={a.attention} onChange={(v) => patch("alerts", { attention: v })} testId="attention-switch" />
      </Row>
      <Row title="Finished downloads" hint="From Chrome, Edge, Firefox and others, with a click to show the file.">
        <Switch label="Finished downloads" checked={a.downloads} onChange={(v) => patch("alerts", { downloads: v })} />
      </Row>
      <div className="py-3">
        <p className="text-sm text-ink-0">Export folders</p>
        <p className="mt-0.5 text-xs text-ink-2">A new file that stops growing in one of these folders (renders, exports, builds) raises "Saved in …".</p>
        <ul className="mt-2 flex flex-col gap-1" data-testid="watch-folders">
          {a.watchFolders.map((f) => (
            <li key={f} className="flex items-center justify-between gap-2 rounded-[var(--radius-row)] bg-surface-2 py-1 pl-3 pr-1 text-xs text-ink-0">
              <span className="truncate">{f}</span>
              <button className="icon-btn size-7" aria-label={`Stop watching ${f}`} onClick={() => patch("alerts", { watchFolders: a.watchFolders.filter((x) => x !== f) })}>
                <X size={13} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <button
          className="pressable mt-2 flex h-8 items-center gap-1.5 rounded-control border-0 bg-surface-2 px-3 text-xs text-ink-0 hover:bg-hover"
          onClick={async () => {
            const f = await bridge.native.PickFolder();
            if (f && !a.watchFolders.includes(f)) patch("alerts", { watchFolders: [...a.watchFolders, f] });
          }}
          data-testid="watch-add"
        >
          <FolderPlus size={13} aria-hidden /> Add a folder
        </button>
      </div>
      <Row title="How long alerts stay out" htmlFor="alert-secs">
        <span className="flex items-center gap-3">
          <input id="alert-secs" type="range" min={2} max={30} value={a.seconds} onChange={(e) => patch("alerts", { seconds: Number(e.target.value) }, true)} className="w-36 accent-[var(--accent)]" />
          <span className="num w-14 text-right text-xs text-ink-2">{a.seconds} s</span>
        </span>
      </Row>
      <div className="py-3">
        <p className="text-sm text-ink-0">Scripts and other tools</p>
        <p className="mt-0.5 text-xs text-ink-2">
          Anything that can run a command can raise an alert. Only programs on this PC can reach it{state.alertApiPort ? ` (port ${state.alertApiPort})` : ""}.
        </p>
        <pre className="mt-2 overflow-x-auto rounded-[var(--radius-row)] bg-surface-2 p-3 text-2xs text-ink-1" data-testid="cli-example">
          PulseNotch.exe notify "Render finished" "final_cut.mp4 · 2.1 GB" --source "DaVinci Resolve"
        </pre>
        <button className="pressable mt-2 h-8 rounded-control border-0 bg-surface-2 px-3 text-xs text-ink-0 hover:bg-hover" onClick={() => void bridge.native.AlertTest()} data-testid="alert-test">
          Send a test alert
        </button>
      </div>
    </>
  );
}
