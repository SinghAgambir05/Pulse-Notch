import { useEffect, useRef } from "react";

/**
 * Raindrops on water, behind the open card's content.
 *
 * A height-field water simulation on the GPU (two float textures, ping-ponged): every frame each cell is
 * pulled toward the average of its neighbours and damped, so a drop spreads out as rings that cross and
 * fade, like rain on a still surface. The surface is lit from the top left: slopes facing the light glow
 * white, slopes facing away darken, the look of the reference photos.
 *
 * Drops fall at random while the card is open (density = `amount`, 0–100) and wherever the card is pressed,
 * so buttons ring when clicked. The loop stops when the card closes or when nothing is moving.
 */

const SIM_SCALE = 1 / 2; // simulation cells per CSS pixel
const STEPS_PER_FRAME = 2;

const VERT = `#version 300 es
in vec2 p;
out vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

const UPDATE = `#version 300 es
precision highp float;
uniform sampler2D state;
uniform vec2 texel;
uniform float damping;
in vec2 uv;
out vec4 o;
void main() {
  vec4 s = texture(state, uv);
  float avg = (texture(state, uv - vec2(texel.x, 0.0)).r + texture(state, uv + vec2(texel.x, 0.0)).r +
               texture(state, uv - vec2(0.0, texel.y)).r + texture(state, uv + vec2(0.0, texel.y)).r) * 0.25;
  s.g += (avg - s.r) * 2.0;
  s.g *= damping;
  s.r += s.g;
  s.r *= 0.999;
  o = s;
}`;

const DROP = `#version 300 es
precision highp float;
uniform sampler2D state;
uniform vec2 center;   // in cells
uniform vec2 size;     // grid size in cells
uniform float radius;  // in cells
uniform float strength;
in vec2 uv;
out vec4 o;
void main() {
  vec4 s = texture(state, uv);
  float d = max(0.0, 1.0 - length(uv * size - center) / radius);
  d = 0.5 - cos(d * 3.14159265) * 0.5;
  s.r -= d * strength;
  o = s;
}`;

const RENDER = `#version 300 es
precision highp float;
uniform sampler2D state;
uniform vec2 texel;
uniform float intensity;
in vec2 uv;
out vec4 o;
void main() {
  float hL = texture(state, uv - vec2(texel.x, 0.0)).r;
  float hR = texture(state, uv + vec2(texel.x, 0.0)).r;
  float hD = texture(state, uv - vec2(0.0, texel.y)).r;
  float hU = texture(state, uv + vec2(0.0, texel.y)).r;
  vec3 n = normalize(vec3(hL - hR, hD - hU, 0.07));
  vec3 light = normalize(vec3(-0.55, 0.65, 0.55));
  float lit = dot(n, light) - dot(vec3(0.0, 0.0, 1.0), light);
  vec3 h = normalize(light + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, h), 0.0), 120.0) * smoothstep(0.0005, 0.01, abs(hL - hR) + abs(hD - hU));
  float glow = max(lit, 0.0) * 2.2 + spec * 0.9;
  float shade = max(-lit, 0.0) * 0.6;
  float a = clamp((glow + shade) * intensity, 0.0, 0.85);
  // Premultiplied: white where the surface catches the light, black where it turns away.
  vec3 c = vec3(clamp(glow * intensity, 0.0, 1.0));
  o = vec4(c, a);
}`;

type Gl = WebGL2RenderingContext;

function program(gl: Gl, frag: string) {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, make(gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(p, 0, "p");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
  return p;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;
function isSoftwareGl(gl: WebGL2RenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return SOFTWARE.test(name);
}

export function RainRipples({ amount = 50, intensity = 1 }: { amount?: number; intensity?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settings = useRef({ amount, intensity });
  settings.current = { amount, intensity };

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, alpha: true, antialias: false });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) return; // no float targets: no rain, nothing breaks
    // A software renderer (no GPU, a remote desktop, CI) would run this simulation on the CPU at 60 fps
    // and make the whole island sluggish, so the rain stays off there.
    if (isSoftwareGl(gl) && !new URLSearchParams(location.search).has("rainOnSoftware")) {
      canvas.dataset.state = "software";
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return;
    }
    canvas.dataset.state = "running";

    let update: WebGLProgram, drop: WebGLProgram, render: WebGLProgram;
    try {
      update = program(gl, UPDATE);
      drop = program(gl, DROP);
      render = program(gl, RENDER);
    } catch {
      return;
    }
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    let w = 0, h = 0;
    let tex: WebGLTexture[] = [];
    let fbo: WebGLFramebuffer[] = [];
    let cur = 0;
    const resize = () => {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      const nw = Math.max(8, Math.round(r.width * SIM_SCALE));
      const nh = Math.max(8, Math.round(r.height * SIM_SCALE));
      if (nw === w && nh === h) return;
      w = nw;
      h = nh;
      tex.forEach((t) => gl.deleteTexture(t));
      fbo.forEach((f) => gl.deleteFramebuffer(f));
      tex = [0, 1].map(() => {
        const t = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      });
      fbo = tex.map((t) => {
        const f = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return f;
      });
    };
    resize();

    // One pass from state[cur] into state[1-cur].
    const pass = (prog: WebGLProgram, set: (loc: (n: string) => WebGLUniformLocation | null) => void) => {
      gl.useProgram(prog);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[1 - cur]);
      gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex[cur]);
      gl.uniform1i(gl.getUniformLocation(prog, "state"), 0);
      set((n) => gl.getUniformLocation(prog, n));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      cur = 1 - cur;
    };

    let quietUntil = 0; // keep simulating this long after the last drop when the rain is off
    const addDrop = (x: number, y: number, radiusPx: number, strength: number) => {
      quietUntil = performance.now() + 6000;
      // x, y in CSS px from the top left of the card; the sim's v axis points up.
      pass(drop, (u) => {
        gl.uniform2f(u("center"), x * SIM_SCALE, h - y * SIM_SCALE);
        gl.uniform2f(u("size"), w, h);
        gl.uniform1f(u("radius"), Math.max(2, radiusPx * SIM_SCALE));
        gl.uniform1f(u("strength"), strength);
      });
    };

    let raf = 0;
    let last = performance.now();
    let nextDrop = last + 200;
    const frame = (now: number) => {
      raf = 0;
      const { amount: a, intensity: k } = settings.current;
      const r = host.getBoundingClientRect();
      if (a > 0 && now >= nextDrop) {
        const big = Math.random() < 0.25;
        addDrop(Math.random() * r.width, Math.random() * r.height, big ? 12 + Math.random() * 6 : 5 + Math.random() * 5, big ? 1.6 : 0.8 + Math.random() * 0.5);
        // 0 → a drop every ~2 s, 100 → several a second.
        const gap = 2000 - a * 17;
        nextDrop = now + gap * (0.4 + Math.random() * 1.2);
      }
      for (let i = 0; i < STEPS_PER_FRAME; i++) {
        pass(update, (u) => {
          gl.uniform2f(u("texel"), 1 / w, 1 / h);
          gl.uniform1f(u("damping"), 0.99);
        });
      }
      gl.useProgram(render);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex[cur]);
      gl.uniform1i(gl.getUniformLocation(render, "state"), 0);
      gl.uniform2f(gl.getUniformLocation(render, "texel"), 1 / w, 1 / h);
      gl.uniform1f(gl.getUniformLocation(render, "intensity"), 0.42 * k);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      last = now;
      // With the rain off, stop once the last rings have died away (no frames while nothing moves).
      if (a > 0 || now < quietUntil) raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    raf = requestAnimationFrame(frame);

    // Press anywhere on the card, buttons included: a drop where the finger landed.
    const onDown = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      addDrop(e.clientX - r.left, e.clientY - r.top, 10, 1.6);
      kick();
    };
    host.addEventListener("pointerdown", onDown);
    const ro = new ResizeObserver(() => { resize(); kick(); });
    ro.observe(host);
    (canvas as HTMLCanvasElement & { __rainDrop?: typeof addDrop }).__rainDrop = (x, y, rad, s) => { addDrop(x, y, rad, s); kick(); };

    return () => {
      cancelAnimationFrame(raf);
      host.removeEventListener("pointerdown", onDown);
      ro.disconnect();
      tex.forEach((t) => gl.deleteTexture(t));
      fbo.forEach((f) => gl.deleteFramebuffer(f));
      [update, drop, render].forEach((p) => gl.deleteProgram(p));
      gl.deleteBuffer(quad);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      void last;
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="rain-ripples pointer-events-none absolute inset-0 h-full w-full"
      style={{ zIndex: -1 }}
      aria-hidden
      data-testid="rain"
    />
  );
}
