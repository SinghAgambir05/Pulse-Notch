import type { AppState, HostEvent, NativeApi, WebMessage } from "./types";

interface WebViewLike {
  hostObjects: { pulse: NativeApi; sync?: unknown };
  postMessage(message: unknown): void;
  postMessageWithAdditionalObjects?(message: unknown, objects: ArrayLike<unknown>): void;
  addEventListener(type: "message", listener: (e: { data: unknown }) => void): void;
}

declare global {
  interface Window {
    chrome?: { webview?: WebViewLike };
  }
}

export const isHosted = (): boolean => typeof window !== "undefined" && !!window.chrome?.webview;

type Listener = (e: HostEvent) => void;

export interface Bridge {
  native: NativeApi;
  post(msg: WebMessage): void;
  postFiles(files: File[]): boolean;
  onEvent(listener: Listener): () => void;
  loadState(): Promise<AppState>;
  mocked: boolean;
}

function hostedBridge(webview: WebViewLike): Bridge {
  const listeners = new Set<Listener>();
  webview.addEventListener("message", (e) => {
    const data = typeof e.data === "string" ? (JSON.parse(e.data) as HostEvent) : (e.data as HostEvent);
    listeners.forEach((l) => l(data));
  });
  const native = webview.hostObjects.pulse;
  return {
    native,
    mocked: false,
    post: (msg) => webview.postMessage(msg),
    postFiles(files) {
      if (!webview.postMessageWithAdditionalObjects || files.length === 0) return false;
      webview.postMessageWithAdditionalObjects({ type: "shelfAdd" } satisfies WebMessage, files);
      return true;
    },
    onEvent(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    async loadState() {
      return JSON.parse(await native.GetState()) as AppState;
    },
  };
}

let bridgePromise: Promise<Bridge> | null = null;

export function getBridge(): Promise<Bridge> {
  if (!bridgePromise) {
    const webview = window.chrome?.webview;
    bridgePromise = webview
      ? Promise.resolve(hostedBridge(webview))
      : import("./mock").then((m) => m.createMockBridge());
  }
  return bridgePromise;
}
