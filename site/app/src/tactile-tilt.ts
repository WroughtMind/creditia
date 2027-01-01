export interface TiltRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TiltOptions {
  surface?: HTMLElement;
  maxX?: number;
  maxY?: number;
  glint?: string;
  isActive?: () => boolean;
  reducedMotion?: MediaQueryList;
}

export interface TiltController {
  reset: () => void;
  sync: () => void;
  destroy: () => void;
}

const VARS = ['--rx', '--ry', '--x', '--y', '--glint'] as const;

/** 复用 Booster Pack（pack/studio.js）的指针倾角与全息高光变量计算。 */
export function tiltVars(
  clientX: number,
  clientY: number,
  rect: TiltRect,
  { maxX = 11, maxY = 14, glint = '0.55' }: Pick<TiltOptions, 'maxX' | 'maxY' | 'glint'> = {},
): Record<(typeof VARS)[number], string> {
  const x = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0.5;
  const y = rect.height > 0 ? Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)) : 0.5;
  return {
    '--rx': `${((0.5 - y) * maxX).toFixed(2)}deg`,
    '--ry': `${((x - 0.5) * maxY).toFixed(2)}deg`,
    '--x': `${(x * 100).toFixed(2)}%`,
    '--y': `${(y * 100).toFixed(2)}%`,
    '--glint': glint,
  };
}

export function attachTactileTilt(el: HTMLElement, options: TiltOptions = {}): TiltController {
  const surface = options.surface ?? el;
  const reduced =
    options.reducedMotion ??
    (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : undefined);

  const reset = () => {
    for (const name of VARS) el.style.removeProperty(name);
  };

  const enabled = () => !reduced?.matches && (options.isActive ? options.isActive() : true);

  const onMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch' || !enabled()) {
      reset();
      return;
    }
    const vars = tiltVars(event.clientX, event.clientY, surface.getBoundingClientRect(), options);
    for (const name of VARS) el.style.setProperty(name, vars[name]);
  };

  const sync = () => {
    if (!enabled()) reset();
  };

  const onReducedChange = () => sync();

  surface.addEventListener('pointermove', onMove);
  surface.addEventListener('pointerleave', reset);
  surface.addEventListener('pointercancel', reset);
  reduced?.addEventListener?.('change', onReducedChange);

  return {
    reset,
    sync,
    destroy() {
      reset();
      surface.removeEventListener('pointermove', onMove);
      surface.removeEventListener('pointerleave', reset);
      surface.removeEventListener('pointercancel', reset);
      reduced?.removeEventListener?.('change', onReducedChange);
    },
  };
}
