export interface VyvyxIntroOptions {
  /** Element the full-screen canvas is attached to. Default: document.body */
  parent?: HTMLElement;
  /** Play the synthesized sting. Default: true */
  audio?: boolean;
  /** Reuse an existing AudioContext (recommended in games). */
  audioContext?: AudioContext | null;
  /** Master volume of the sting, 0..1. Default: 0.5 */
  volume?: number;
  /** Element or element id removed once the first frame is drawn (a load cover). */
  cover?: HTMLElement | string | null;
  /** CSS background of the canvas. Default: '#07062A' */
  background?: string;
  /** z-index of the canvas. Default: 9999 */
  zIndex?: number;
  /** Test hook: returns the current time in seconds instead of the real clock. */
  clock?: (() => number) | null;
}
/** Plays the ~3.2 s Vyvyx studio intro. Resolves when it ends or is skipped. */
export function playVyvyxIntro(options?: VyvyxIntroOptions): Promise<void>;
