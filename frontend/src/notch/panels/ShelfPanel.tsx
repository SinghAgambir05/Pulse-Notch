import { ArrowUpFromLine, FileArchive, FileAudio, FileImage, FileText, FileVideo, File as FileIcon, Smartphone, X } from "lucide-react";
import QRCode from "qrcode";
import { useMemo, useRef } from "react";
import type { NativeApi, PhoneShare, ShelfItem } from "../../bridge/types";
import { bytes, mmss } from "../../lib/format";
import { useTicker } from "../../state/store";

const extIcon = (ext: string) => {
  if (["png", "jpg", "jpeg", "gif", "webp", "heic", "svg"].includes(ext)) return FileImage;
  if (["mp4", "mkv", "mov", "webm", "avi"].includes(ext)) return FileVideo;
  if (["mp3", "wav", "flac", "m4a", "ogg"].includes(ext)) return FileAudio;
  if (["zip", "7z", "rar", "tar", "gz"].includes(ext)) return FileArchive;
  if (["pdf", "txt", "md", "doc", "docx", "rtf"].includes(ext)) return FileText;
  return FileIcon;
};

/** QR rendered from the module matrix with token colours. Generated on-device, nothing leaves the PC. */
function Qr({ value }: { value: string }) {
  const { size, path } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.get(x, y)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
    return { size: n + 4, path: d };
  }, [value]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="size-[148px] shrink-0 rounded-[var(--radius-row)]" role="img" aria-label="QR code with the download link" data-testid="phone-qr" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="var(--ink-0)" />
      <path d={path} fill="var(--surface-0)" />
    </svg>
  );
}

function PhoneShareView({ phone, native }: { phone: PhoneShare; native: NativeApi }) {
  const live = phone.status === "waiting" || phone.status === "downloading" || phone.status === "connected";
  useTicker(live, 1000);
  const left = phone.expiresAt ? Math.max(0, (phone.expiresAt - Date.now()) / 1000) : 0;
  const trackpad = phone.kind === "trackpad";
  const statusLine: Record<PhoneShare["status"], string> = trackpad
    ? {
        idle: "",
        waiting: `Scan with your phone's camera, same Wi-Fi only. The page turns your screen into a trackpad. Closes after ${mmss(left)} idle.`,
        connected: "Connected. One finger moves, tap clicks, two fingers scroll or right-click.",
        downloading: "",
        done: "",
        expired: "Closed after being idle.",
        error: phone.error ?? "Couldn't start the trackpad.",
      }
    : {
        idle: "",
        waiting: `Scan with your phone's camera. Same Wi-Fi only. Stops in ${mmss(left)} or after one download.`,
        connected: "",
        downloading: `Downloading… ${Math.round(phone.progress * 100)}%`,
        done: "Sent. The link is closed.",
        expired: "Link expired. Nothing was downloaded.",
        error: phone.error ?? "Couldn't start the share.",
      };
  return (
    <div className="flex h-full items-center gap-5" data-testid="phone-share">
      {phone.url && live ? (
        <Qr value={phone.url} />
      ) : (
        <div className="grid size-[148px] shrink-0 place-items-center rounded-[var(--radius-row)] bg-raised text-ink-2">
          <Smartphone size={28} aria-hidden />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className="text-md font-[var(--weight-semibold)]">{trackpad ? "Phone as trackpad" : "Send to phone"}</h2>
        {!trackpad && <p className="truncate text-sm text-ink-0" title={phone.fileName ?? ""}>{phone.fileName}</p>}
        <p className="text-xs text-ink-1" data-testid="phone-status" aria-live="polite">{statusLine[phone.status]}</p>
        {phone.status === "downloading" && (
          <div className="h-1 overflow-hidden rounded-control bg-hairline-strong">
            <div className="h-full bg-accent" style={{ width: `${phone.progress * 100}%` }} />
          </div>
        )}
        {phone.url && phone.status === "waiting" && <p className="num truncate text-2xs text-ink-2" title={phone.url}>{phone.url}</p>}
        <div className="mt-1">
          <button className="pressable rounded-control border border-hairline-strong bg-transparent px-4 py-1.5 text-xs text-ink-0 hover:bg-hover" onClick={() => native.StopPhoneShare()} data-testid="phone-stop">
            {live ? (trackpad ? "Stop trackpad" : "Stop sharing") : "Done"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Second phone option, same QR flow and LAN server as "Send to phone". */
function TrackpadButton({ native }: { native: NativeApi }) {
  return (
    <button
      className="pressable flex shrink-0 items-center gap-2 rounded-control border border-hairline-strong bg-transparent px-3 py-1.5 text-xs text-ink-0 hover:bg-hover"
      onClick={() => native.StartTrackpad()}
      data-testid="start-trackpad"
    >
      <Smartphone size={13} aria-hidden />
      Use phone as trackpad
    </button>
  );
}

export function ShelfPanel({ items, phone, native, dragActive }: { items: ShelfItem[]; phone: PhoneShare; native: NativeApi; dragActive: boolean }) {
  const dragStart = useRef<{ id: string; x: number; y: number } | null>(null);

  if (phone.status !== "idle") return <PhoneShareView phone={phone} native={native} />;

  if (items.length === 0) {
    return (
      <div
        className={`flex h-full flex-col items-center justify-center gap-2 rounded-panel border border-dashed text-center transition-colors duration-[var(--dur-hover)] ${dragActive ? "border-accent bg-accent-soft" : "border-hairline-strong"}`}
        data-testid="shelf-empty"
      >
        <ArrowUpFromLine size={22} className={dragActive ? "text-accent" : "text-ink-3"} aria-hidden />
        <p className="text-md font-[var(--weight-medium)] text-ink-1">{dragActive ? "Drop to hold here" : "Drop files on the notch to hold them"}</p>
        <p className="max-w-[40ch] text-xs text-ink-2">Drag them back out into any folder or app, or send one to your phone over Wi-Fi.</p>
        <TrackpadButton native={native} />
      </div>
    );
  }

  return (
    <div className={`flex h-full flex-col rounded-panel transition-colors duration-[var(--dur-hover)] ${dragActive ? "bg-accent-soft" : ""}`} data-testid="shelf-panel">
      <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-3 gap-2 overflow-y-auto" aria-label="Shelf">
        {items.map((item) => {
          const Icon = extIcon(item.ext);
          return (
            <li
              key={item.id}
              data-testid="shelf-item"
              className="row group relative flex flex-col gap-2 bg-raised p-3"
              onPointerDown={(e) => (dragStart.current = { id: item.id, x: e.clientX, y: e.clientY })}
              onPointerMove={(e) => {
                const s = dragStart.current;
                if (s && s.id === item.id && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6) {
                  dragStart.current = null;
                  void native.ShelfBeginDragOut(item.id); // host runs the OS drag; a completed move removes it
                }
              }}
              onPointerUp={() => (dragStart.current = null)}
              title="Drag out to move it"
            >
              <Icon size={20} className="text-ink-1" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate text-sm text-ink-0">{item.name}</span>
                <span className="num block text-2xs text-ink-2">{bytes(item.size)}</span>
              </span>
              <div className="absolute right-1 top-1 flex opacity-0 transition-opacity duration-[var(--dur-hover)] group-focus-within:opacity-100 group-hover:opacity-100">
                <button className="icon-btn pressable size-7" aria-label={`Send ${item.name} to phone`} title="Send to phone" onPointerDown={(e) => e.stopPropagation()} onClick={() => native.SendFileToPhone(item.path)} data-testid="shelf-send">
                  <Smartphone size={14} aria-hidden />
                </button>
                <button className="icon-btn pressable size-7" aria-label={`Remove ${item.name} from shelf`} title="Remove" onPointerDown={(e) => e.stopPropagation()} onClick={() => native.ShelfRemove(item.id)}>
                  <X size={14} aria-hidden />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-2xs text-ink-2">Drag a file out to move it. Files stay where they are on disk until then.</p>
        <TrackpadButton native={native} />
      </div>
    </div>
  );
}
