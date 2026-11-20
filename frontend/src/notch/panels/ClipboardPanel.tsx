import { Ban, Check, Files, Image as ImageIcon, Pin, Trash2, Type } from "lucide-react";
import { useState } from "react";
import type { ClipItem, NativeApi } from "../../bridge/types";
import { ago, processLabel } from "../../lib/format";

const kindIcon = { text: Type, image: ImageIcon, files: Files } as const;

export function ClipboardPanel({ items, native, max }: { items: ClipItem[]; native: NativeApi; max: number }) {
  const [copied, setCopied] = useState<string | null>(null);
  const sorted = [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.copiedAt - a.copiedAt);
  const unpinned = items.filter((i) => !i.pinned).length;

  if (items.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center" data-testid="clip-empty">
        <Type size={22} className="text-ink-3" aria-hidden />
        <p className="text-md font-[var(--weight-medium)] text-ink-1">Clipboard history is empty</p>
        <p className="max-w-[40ch] text-xs text-ink-2">Copy something with Ctrl+C. The last {max} items stay here; pinned ones stay until you remove them.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col" data-testid="clipboard-panel">
      <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto pr-1" aria-label="Clipboard history">
        {sorted.map((item) => {
          const Icon = kindIcon[item.kind];
          const isCopied = copied === item.id;
          return (
            <li key={item.id} className="row group flex items-center gap-3 px-2 py-2" data-testid="clip-row">
              <button
                className="pressable flex min-w-0 flex-1 items-center gap-3 border-0 bg-transparent p-0 text-left"
                onClick={async () => {
                  await native.ClipboardRecopy(item.id);
                  setCopied(item.id);
                  setTimeout(() => setCopied((c) => (c === item.id ? null : c)), 1200);
                }}
                aria-label={`Copy again: ${item.kind === "image" ? "image" : item.preview}`}
              >
                <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-[var(--radius-row)] bg-raised text-ink-1">
                  {item.kind === "image" && item.preview.startsWith("data:") ? (
                    <img src={item.preview} alt="" className="size-full object-cover" />
                  ) : isCopied ? (
                    <Check size={15} className="text-accent" aria-hidden />
                  ) : (
                    <Icon size={15} aria-hidden />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink-0">{item.kind === "image" ? "Image" : item.preview}</span>
                  <span className="flex justify-between gap-3 text-2xs text-ink-2">
                    {isCopied ? (
                      <span className="text-accent">Copied to clipboard</span>
                    ) : (
                      <>
                        <span className="truncate">{processLabel(item.sourceProcess)}</span>
                        <span className="shrink-0 text-ink-3">{ago(item.copiedAt)}</span>
                      </>
                    )}
                  </span>
                </span>
              </button>
              <div className="flex shrink-0 items-center opacity-0 transition-opacity duration-[var(--dur-hover)] group-focus-within:opacity-100 group-hover:opacity-100 has-[[aria-pressed=true]]:opacity-100">
                <button
                  className="icon-btn pressable"
                  aria-label={item.pinned ? "Unpin" : "Pin"}
                  aria-pressed={item.pinned}
                  title={item.pinned ? "Unpin" : "Pin"}
                  onClick={() => native.ClipboardSetPinned(item.id, !item.pinned)}
                  data-testid="clip-pin"
                >
                  <Pin size={15} className={item.pinned ? "text-accent" : undefined} fill={item.pinned ? "currentColor" : "none"} aria-hidden />
                </button>
                <button
                  className="icon-btn pressable"
                  aria-label={`Stop recording from ${processLabel(item.sourceProcess)}`}
                  title={`Stop recording from ${processLabel(item.sourceProcess)}`}
                  onClick={() => native.ClipboardExcludeProcess(item.sourceProcess)}
                >
                  <Ban size={15} aria-hidden />
                </button>
                <button className="icon-btn pressable" aria-label="Remove from history" title="Remove" onClick={() => native.ClipboardDelete(item.id)}>
                  <Trash2 size={15} aria-hidden />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex items-center justify-between border-t border-hairline pt-2 text-2xs text-ink-2">
        <span className="num">{items.length}/{max}</span>
        <button
          className="pressable rounded-control border-0 bg-transparent px-3 py-1 text-xs text-ink-1 hover:bg-hover hover:text-ink-0 disabled:text-ink-3"
          disabled={unpinned === 0}
          onClick={() => native.ClipboardClear()}
        >
          Clear unpinned
        </button>
      </div>
    </div>
  );
}
