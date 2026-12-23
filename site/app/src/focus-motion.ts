import type { Art } from '../../../packages/render/src/export.ts';
import { scrollTransforms } from '../../../packages/render/src/scroll-motion.ts';
import { scrollAtlas } from '../../../packages/render/src/scroll-compositor.ts';
import { prepareScrollCanvas } from '../../../packages/render/src/scroll-player.ts';

export interface FocusMotionState {
  paused: boolean;
  stopped: boolean;
}

export interface FocusMotionController {
  (): void;
  pause(): void;
  resume(): void;
  toggle(): boolean;
  stop(): void;
  readonly paused: boolean;
  readonly stopped: boolean;
}

/** 一次播放只拥有自己的图层、URL 和线程；静态图始终留在下面。 */
export function playFocusMotion(
  root: HTMLElement, art: Art, preview: Blob,
  frames: (signal: AbortSignal) => Promise<Blob[]>, duration: number,
  place: (size: Pick<Art, 'w' | 'h'>) => void, onError: (error: unknown) => void,
  scrollPreview?: (svg: string) => Promise<Blob>,
  onState?: (state: FocusMotionState) => void,
): FocusMotionController {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const makeController = (
    stopFn: () => void,
    pauseFn: () => void,
    resumeFn: () => void,
    isPaused: () => boolean,
    isStopped: () => boolean,
  ): FocusMotionController => {
    const fn = (() => stopFn()) as FocusMotionController;
    fn.stop = stopFn;
    fn.pause = pauseFn;
    fn.resume = resumeFn;
    fn.toggle = () => {
      if (isStopped()) return false;
      if (isPaused()) { resumeFn(); return false; }
      pauseFn();
      return true;
    };
    Object.defineProperties(fn, {
      paused: { get: isPaused, enumerable: true },
      stopped: { get: isStopped, enumerable: true },
    });
    return fn;
  };
  if (reduced.matches) {
    onState?.({ paused: false, stopped: true });
    return makeController(() => {}, () => {}, () => {}, () => false, () => true);
  }
  const controller = new AbortController(), urls: string[] = [];
  let frame = 0, active: HTMLElement | null = null, animation: Animation | null = null;
  let stopped = false, paused = false;
  let resumeLoop: (() => void) | null = null;
  let material: Awaited<ReturnType<typeof prepareScrollCanvas>> | null = null;
  const emitState = () => onState?.({ paused, stopped });
  const stop = () => {
    if (stopped) return;
    stopped = true;
    paused = false;
    resumeLoop = null;
    controller.abort(); cancelAnimationFrame(frame); frame = 0; animation?.cancel(); animation = null;
    material?.destroy(); material = null;
    active?.remove(); active = null;
    root.classList.remove('motion-playing', 'motion-scroll');
    reduced.removeEventListener('change', preferenceChanged);
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
    place(art);
    emitState();
  };
  const pause = () => {
    if (stopped || paused) return;
    paused = true;
    cancelAnimationFrame(frame); frame = 0;
    animation?.pause?.();
    emitState();
  };
  const resume = () => {
    if (stopped || !paused || reduced.matches) return;
    paused = false;
    if (animation) animation.play?.();
    else resumeLoop?.();
    emitState();
  };
  const preferenceChanged = () => { if (reduced.matches) stop(); };
  reduced.addEventListener('change', preferenceChanged);
  const imageOf = async (blob: Blob) => {
    if (stopped) return null;
    const image = new Image(), url = URL.createObjectURL(blob);
    urls.push(url); image.src = url;
    image.alt = ''; image.draggable = false; image.className = 'focus-motion-frame';
    await image.decode();
    return stopped ? null : image;
  };
  void (async () => {
    if (art.motion?.kind === 'scroll') {
      if (art.motion.material && scrollPreview) {
        const motion = art.motion, atlas = scrollAtlas(art.svg, art.w, art.h, motion);
        const source = await scrollPreview(atlas.svg);
        if (stopped) return;
        const player = await prepareScrollCanvas(source, atlas, motion, Math.ceil((root.clientWidth || motion.viewW) * (globalThis.devicePixelRatio || 1)), controller.signal);
        if (stopped) { player.destroy(); return; }
        material = player;
        const screen = document.createElement('div'); screen.className = 'focus-motion-screen';
        screen.style.aspectRatio = `${motion.viewW} / ${motion.viewH}`; screen.style.background = art.bg;
        screen.appendChild(player.canvas); active = screen;
        root.classList.add('motion-playing', 'motion-scroll'); root.appendChild(screen);
        let elapsed = 0, lastNow: number | undefined;
        const total = motion.secs * 1000;
        const paint = (now: number) => {
          if (stopped || paused) return;
          if (lastNow === undefined) lastNow = now;
          else { elapsed += Math.max(0, now - lastNow); lastNow = now; }
          const p = Math.min(1, elapsed / total); player.paint(p);
          if (p < 1) frame = requestAnimationFrame(paint);
          else { stop(); if (root.parentElement) root.parentElement.scrollTop = root.parentElement.scrollHeight; }
        };
        resumeLoop = () => { lastNow = undefined; frame = requestAnimationFrame(paint); };
        if (paused) player.paint(0);
        else frame = requestAnimationFrame(paint);
        return;
      }
      const image = await imageOf(preview);
      if (!image || stopped) return;
      const motion = art.motion, screen = document.createElement('div');
      screen.className = 'focus-motion-screen';
      screen.style.aspectRatio = `${motion.viewW} / ${motion.viewH}`;
      screen.style.background = art.bg;
      screen.appendChild(image); active = screen;
      root.classList.add('motion-playing', 'motion-scroll'); root.appendChild(screen);
      animation = image.animate(scrollTransforms(motion.keys, art.h), { duration: motion.secs * 1000, easing: 'linear', fill: 'forwards' });
      animation.onfinish = () => {
        if (stopped) return;
        stop();
        // 完整长图仍可手动浏览；停在刚看到的末尾，取景框始终不变。
        if (root.parentElement) root.parentElement.scrollTop = root.parentElement.scrollHeight;
      };
      if (paused) animation.pause?.();
      return;
    }
    const blobs = await frames(controller.signal);
    if (stopped) return;
    if (blobs.length < 2) throw new Error('Animation did not return enough frames');
    const images = await Promise.all(blobs.map(imageOf));
    if (stopped) return;
    let elapsed = 0, lastNow: number | undefined, shown = -1;
    const showAt = (at: number) => {
      if (at !== shown) {
        active?.remove(); active = images[at]!; shown = at;
        root.classList.add('motion-playing'); root.appendChild(active);
      }
    };
    const paint = (now: number) => {
      if (stopped || paused) return;
      if (lastNow === undefined) lastNow = now;
      else { elapsed += Math.max(0, now - lastNow); lastNow = now; }
      if (elapsed >= duration) { stop(); return; }
      const at = Math.min(images.length - 1, Math.floor(elapsed / duration * images.length));
      showAt(at);
      frame = requestAnimationFrame(paint);
    };
    resumeLoop = () => { lastNow = undefined; frame = requestAnimationFrame(paint); };
    if (paused) showAt(0);
    else frame = requestAnimationFrame(paint);
  })().catch((error) => {
    if (stopped) return;
    stop(); onError(error);
  });
  return makeController(stop, pause, resume, () => paused, () => stopped);
}
