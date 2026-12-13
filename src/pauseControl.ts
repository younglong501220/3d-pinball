// 暫停功能：畫面上的暫停鈕、暫停畫面（繼續遊戲），P／Esc 快捷鍵，切到別的分頁時自動暫停。
// 暫停時會一併暫停遊戲聲音（Web Audio 與 <audio>），繼續時恢復。
// 用法：在 main.tsx 最前面 import 這個檔（才能接管之後建立的聲音），
// 遊戲迴圈裡用 gamePause.isPaused() 判斷要不要更新，並在繼續時重設計時（見 onResume）。

type Listener = (paused: boolean) => void;

interface MountOptions {
  /** 暫停鈕放在哪個元素的右上角（可給函式，遊戲重建畫面時也找得到）；不給就固定在整個畫面右上角 */
  container?: HTMLElement | null | (() => HTMLElement | null | undefined);
  /** 只在這個條件成立時才能暫停／顯示暫停鈕（例如遊戲進行中）；預設一律可以 */
  canPause?: () => boolean;
  /** 暫停鈕離角落的距離（px） */
  top?: number;
  right?: number;
  /** 快捷鍵；預設 P 與 Esc。遊戲已經把 Esc 拿去做別的事時可以只留 P */
  keys?: string[];
  /** 暫停鈕放左上角 */
  left?: boolean;
}

// ---- 接管聲音：記錄遊戲建立的 AudioContext，暫停時一起暫停 ----
const contexts = new Set<AudioContext>();
const suspendedByUs = new Set<AudioContext>();
const mediaPausedByUs = new Set<HTMLMediaElement>();
if (typeof window !== 'undefined') {
  const wrap = (name: 'AudioContext' | 'webkitAudioContext') => {
    const Orig = (window as unknown as Record<string, typeof AudioContext | undefined>)[name];
    if (!Orig || (Orig as unknown as { __pauseWrapped?: boolean }).__pauseWrapped) return;
    const Wrapped = function (this: AudioContext, ...args: ConstructorParameters<typeof AudioContext>) {
      const ctx = new Orig(...args);
      contexts.add(ctx);
      return ctx;
    } as unknown as typeof AudioContext;
    Wrapped.prototype = Orig.prototype;
    (Wrapped as unknown as { __pauseWrapped: boolean }).__pauseWrapped = true;
    (window as unknown as Record<string, unknown>)[name] = Wrapped;
  };
  wrap('AudioContext');
  wrap('webkitAudioContext');
}

function muteAll() {
  contexts.forEach((ctx) => {
    if (ctx.state === 'running') {
      suspendedByUs.add(ctx);
      ctx.suspend().catch(() => {});
    }
  });
  document.querySelectorAll('audio, video').forEach((el) => {
    const m = el as HTMLMediaElement;
    if (!m.paused) { mediaPausedByUs.add(m); m.pause(); }
  });
}

function unmuteAll() {
  suspendedByUs.forEach((ctx) => ctx.resume().catch(() => {}));
  suspendedByUs.clear();
  mediaPausedByUs.forEach((m) => m.play().catch(() => {}));
  mediaPausedByUs.clear();
}

class GamePause {
  private paused = false;
  private listeners = new Set<Listener>();
  private opts: MountOptions = {};
  private btn: HTMLButtonElement | null = null;
  private overlay: HTMLDivElement | null = null;
  private timer = 0;

  isPaused = () => this.paused;

  /** 狀態改變時通知（React 可用 useSyncExternalStore 或 useEffect 訂閱） */
  subscribe = (fn: Listener) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  setPaused(p: boolean) {
    if (p && this.opts.canPause && !this.opts.canPause()) return;
    if (p === this.paused) return;
    this.paused = p;
    if (p) muteAll(); else unmuteAll();
    this.render();
    this.listeners.forEach((fn) => fn(p));
  }

  toggle = () => this.setPaused(!this.paused);

  mount(opts: MountOptions = {}) {
    this.opts = opts;
    if (typeof document === 'undefined' || this.btn) return () => {};
    const style = document.createElement('style');
    style.textContent = `
      .gp-btn{position:fixed;z-index:2147481000;width:44px;height:44px;border-radius:12px;border:2px solid rgba(255,255,255,.55);
        background:rgba(15,23,42,.6);color:#fff;font:800 16px/1 system-ui,-apple-system,"Noto Sans TC",sans-serif;
        display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,.35);
        -webkit-tap-highlight-color:transparent;touch-action:manipulation;padding:0}
      .gp-btn:hover{background:rgba(30,41,59,.8)}
      .gp-btn.gp-hidden,.gp-ov.gp-hidden{display:none}
      .gp-ov{position:fixed;inset:0;z-index:2147481500;background:rgba(2,6,23,.62);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);
        display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;color:#fff;
        font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif;text-align:center;padding:24px}
      .gp-ov h2{margin:0;font-size:34px;font-weight:900;letter-spacing:.12em;text-shadow:0 2px 12px rgba(0,0,0,.5)}
      .gp-ov p{margin:0;font-size:14px;opacity:.8}
      .gp-ov button{min-width:180px;min-height:48px;border-radius:14px;border:0;background:#fbbf24;color:#1e293b;
        font:900 18px system-ui,-apple-system,"Noto Sans TC",sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35)}
      .gp-ov button:hover{background:#fcd34d}
    `;
    document.head.appendChild(style);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gp-btn';
    btn.setAttribute('aria-label', '暫停遊戲');
    btn.title = '暫停（P）';
    btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="3" y="2" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="11" y="2" width="4" height="14" rx="1.2" fill="currentColor"/></svg>';
    btn.addEventListener('click', (e) => { e.stopPropagation(); this.setPaused(true); });
    ['pointerdown', 'mousedown', 'touchstart'].forEach((t) => btn.addEventListener(t, (e) => e.stopPropagation()));

    const ov = document.createElement('div');
    ov.className = 'gp-ov gp-hidden';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', '遊戲已暫停');
    const keys = opts.keys ?? ['p', 'P', 'Escape'];
    const keyHint = keys.includes('Escape') ? '按 P 或 Esc 也可以繼續' : '按 P 也可以繼續';
    ov.innerHTML = `<h2><svg width="26" height="26" viewBox="0 0 18 18" aria-hidden="true" style="vertical-align:-3px;margin-right:10px"><rect x="3" y="2" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="11" y="2" width="4" height="14" rx="1.2" fill="currentColor"/></svg>已暫停</h2><button type="button">繼續遊戲</button><p>${keyHint}</p>`;
    ov.querySelector('button')!.addEventListener('click', (e) => { e.stopPropagation(); this.setPaused(false); });
    ['pointerdown', 'mousedown', 'touchstart', 'click', 'wheel'].forEach((t) => ov.addEventListener(t, (e) => e.stopPropagation()));

    document.body.append(btn, ov);
    this.btn = btn;
    this.overlay = ov;

    const onKey = (e: KeyboardEvent) => {
      if (!keys.includes(e.key)) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) return;
      if (!this.paused && this.opts.canPause && !this.opts.canPause()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.toggle();
    };
    // 用捕獲階段，搶在遊戲自己的按鍵處理之前；暫停中擋掉其他按下的鍵（放開的鍵照常送出，避免卡鍵）
    const blockKeys = (e: KeyboardEvent) => { if (this.paused && !keys.includes(e.key)) e.stopImmediatePropagation(); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keydown', blockKeys, true);
    const onVis = () => { if (document.hidden) this.setPaused(true); };
    document.addEventListener('visibilitychange', onVis);

    const onLayout = () => this.render();
    window.addEventListener('scroll', onLayout, true);
    window.addEventListener('resize', onLayout);
    this.timer = window.setInterval(() => this.render(), 300);
    this.render();
    return () => {
      window.removeEventListener('scroll', onLayout, true);
      window.removeEventListener('resize', onLayout);
      window.clearInterval(this.timer);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keydown', blockKeys, true);
      document.removeEventListener('visibilitychange', onVis);
      btn.remove(); ov.remove(); style.remove();
      this.btn = null; this.overlay = null;
    };
  }

  private render() {
    const { btn, overlay: ov } = this;
    if (!btn || !ov) return;
    const can = !this.opts.canPause || this.opts.canPause();
    // 遊戲結束或回到標題時，自動解除暫停
    if (this.paused && !can) { this.paused = false; unmuteAll(); this.listeners.forEach((fn) => fn(false)); }
    ov.classList.toggle('gp-hidden', !this.paused);
    btn.classList.toggle('gp-hidden', this.paused || !can);
    const top = this.opts.top ?? 10;
    const side = this.opts.right ?? 10;
    const c = typeof this.opts.container === 'function' ? this.opts.container() : this.opts.container;
    if (c && c.isConnected) {
      const r = c.getBoundingClientRect();
      btn.style.top = `${Math.max(4, r.top + top)}px`;
      if (this.opts.left) { btn.style.left = `${r.left + side}px`; btn.style.right = ''; }
      else { btn.style.left = `${r.right - side - 44}px`; btn.style.right = ''; }
    } else {
      btn.style.top = `calc(${top}px + env(safe-area-inset-top))`;
      if (this.opts.left) { btn.style.left = `calc(${side}px + env(safe-area-inset-left))`; btn.style.right = ''; }
      else { btn.style.right = `calc(${side}px + env(safe-area-inset-right))`; btn.style.left = ''; }
    }
  }
}

export const gamePause = new GamePause();
