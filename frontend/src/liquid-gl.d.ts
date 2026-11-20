declare module "liquid-gl" {
  interface LiquidGLOptions {
    target: string;
    snapshot?: string;
    resolution?: number;
    refraction?: number;
    aberration?: number;
    bevelDepth?: number;
    bevelWidth?: number;
    frost?: number;
    shadow?: boolean;
    specular?: boolean;
    reveal?: "none" | "fade";
    tint?: string | null;
    zIndex?: number;
    content?: string | boolean;
    on?: { init?: (instance: unknown) => void };
  }
  interface LiquidGL {
    (options: LiquidGLOptions): unknown;
    registerDynamic(elements: string | Element[]): void;
    syncWith(config: Record<string, unknown>): unknown;
  }
  const liquidGL: LiquidGL;
  export default liquidGL;
}
