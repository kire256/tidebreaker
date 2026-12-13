// Display settings: window mode (desktop app / browser fullscreen) and the HUD safe area for ultrawide screens.
import type { Game } from './game';

export type WindowMode = 'windowed' | 'fullscreen' | 'borderless';
export type HudWidth = 'full' | '21:9' | '16:9';

/** bridge exposed by the Windows/desktop app's preload script (absent in the browser and on Android) */
interface DesktopBridge { isDesktop: true; edition?: { edition: 'full' | 'demo'; steam: boolean; steamFullAppId: number; store?: string; storeUrl?: string }; unlockAchievement?(id: string): Promise<boolean>; openStore?(): Promise<void>; getMode(): Promise<WindowMode>; setMode(m: WindowMode): Promise<void>; onModeChanged(cb: (m: WindowMode) => void): void }
export const desktop: DesktopBridge | undefined = (window as any).tidebreakerDesktop;
const canFullscreen = !!document.documentElement.requestFullscreen;

const HUD_ASPECT: Record<HudWidth, number> = { full: Infinity, '21:9': 64 / 27, '16:9': 16 / 9 };

/** keep HUD panels and menus inside a centred area so they don't end up in the far corners of a 32:9 screen */
export function applyHudWidth(w: HudWidth) {
  const side = Math.max(0, (innerWidth - innerHeight * HUD_ASPECT[w]) / 2);
  document.documentElement.style.setProperty('--side', `${Math.round(side)}px`);
}

export function setupDisplay(g: Game) {
  const sel = document.getElementById('opt-window') as HTMLSelectElement;
  const label = sel.closest('label') as HTMLElement;
  const hud = document.getElementById('opt-hudw') as HTMLSelectElement;
  hud.value = g.settings.hudWidth;
  hud.addEventListener('change', () => { g.settings.hudWidth = hud.value as HudWidth; g.saveSettings(); applyHudWidth(g.settings.hudWidth); });
  addEventListener('resize', () => applyHudWidth(g.settings.hudWidth));
  applyHudWidth(g.settings.hudWidth);

  if (desktop) {
    // desktop app: three modes, applied by the app window itself
    desktop.getMode().then((m) => { sel.value = m; });
    desktop.onModeChanged((m) => { sel.value = m; });
    sel.addEventListener('change', () => desktop.setMode(sel.value as WindowMode));
  } else if (canFullscreen && !(window as any).Capacitor?.isNativePlatform?.()) {
    // browser: windowed or fullscreen (browsers have no borderless mode)
    sel.querySelector('option[value=borderless]')?.remove();
    const sync = () => { sel.value = document.fullscreenElement ? 'fullscreen' : 'windowed'; };
    document.addEventListener('fullscreenchange', sync);
    sync();
    sel.addEventListener('change', () => {
      if (sel.value === 'fullscreen') document.documentElement.requestFullscreen().catch(sync);
      else if (document.fullscreenElement) document.exitFullscreen().catch(sync);
    });
  } else label.style.display = 'none';

  // Alt+Enter or F11 toggles fullscreen
  addEventListener('keydown', (e) => {
    if (!((e.key === 'Enter' && e.altKey) || e.key === 'F11')) return;
    e.preventDefault();
    if (desktop) desktop.getMode().then((m) => desktop.setMode(m === 'windowed' ? 'fullscreen' : 'windowed'));
    else if (canFullscreen) { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
  });
}
