export const DIRECTIONS = Object.freeze({
  up: Object.freeze({ x: 0, z: -1, name: 'up' }),
  down: Object.freeze({ x: 0, z: 1, name: 'down' }),
  left: Object.freeze({ x: -1, z: 0, name: 'left' }),
  right: Object.freeze({ x: 1, z: 0, name: 'right' }),
});

const KEY_TO_DIR = Object.freeze({
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
});

function isOpposite(dirA, dirB) {
  return dirA.x === -dirB.x && dirA.z === -dirB.z;
}

/**
 * Cross-platform input handler supporting:
 * - Keyboard (Arrows, WASD, Space/P pause, Enter start/restart, M mute)
 * - Full-screen touch swipe gestures with configurable deadzone
 * - Translucent on-screen D-pad buttons
 * - Max-2 buffered direction queue to prevent rapid double-tap self-reversals
 */
export class InputController {
  constructor({
    swipeTarget,
    dpadElement,
    deadzone = 28,
    maxQueueLength = 2,
    onUnlockAudio = () => {},
    onPauseToggle = () => {},
    onConfirm = () => {},
    onMuteToggle = () => {},
    onTurnAccepted = () => {},
    isPlaying = () => false,
  }) {
    this.swipeTarget = swipeTarget;
    this.dpadElement = dpadElement;
    this.deadzone = deadzone;
    this.maxQueueLength = maxQueueLength;

    this.onUnlockAudio = onUnlockAudio;
    this.onPauseToggle = onPauseToggle;
    this.onConfirm = onConfirm;
    this.onMuteToggle = onMuteToggle;
    this.onTurnAccepted = onTurnAccepted;
    this.isPlaying = isPlaying;

    this.queue = [];
    this.touchStart = null;
    this.touchTriggered = false;
    this.activeTouchId = null;

    this._boundKeyDown = this._handleKeyDown.bind(this);
    this._boundTouchStart = this._handleTouchStart.bind(this);
    this._boundTouchMove = this._handleTouchMove.bind(this);
    this._boundTouchEnd = this._handleTouchEnd.bind(this);
    this._boundDpadDown = this._handleDpadDown.bind(this);
    this._boundDpadUp = this._handleDpadUp.bind(this);

    this._bindEvents();
  }

  _bindEvents() {
    window.addEventListener('keydown', this._boundKeyDown, { passive: false });

    if (this.swipeTarget) {
      this.swipeTarget.addEventListener('touchstart', this._boundTouchStart, { passive: false });
      this.swipeTarget.addEventListener('touchmove', this._boundTouchMove, { passive: false });
      this.swipeTarget.addEventListener('touchend', this._boundTouchEnd, { passive: true });
      this.swipeTarget.addEventListener('touchcancel', this._boundTouchEnd, { passive: true });
    }

    if (this.dpadElement) {
      this.dpadButtons = Array.from(this.dpadElement.querySelectorAll('[data-dir]'));
      for (const btn of this.dpadButtons) {
        btn.addEventListener('pointerdown', this._boundDpadDown, { passive: false });
        btn.addEventListener('pointerup', this._boundDpadUp);
        btn.addEventListener('pointercancel', this._boundDpadUp);
        btn.addEventListener('pointerleave', this._boundDpadUp);
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
      }
    } else {
      this.dpadButtons = [];
    }
  }

  destroy() {
    window.removeEventListener('keydown', this._boundKeyDown);

    if (this.swipeTarget) {
      this.swipeTarget.removeEventListener('touchstart', this._boundTouchStart);
      this.swipeTarget.removeEventListener('touchmove', this._boundTouchMove);
      this.swipeTarget.removeEventListener('touchend', this._boundTouchEnd);
      this.swipeTarget.removeEventListener('touchcancel', this._boundTouchEnd);
    }

    for (const btn of this.dpadButtons) {
      btn.removeEventListener('pointerdown', this._boundDpadDown);
      btn.removeEventListener('pointerup', this._boundDpadUp);
      btn.removeEventListener('pointercancel', this._boundDpadUp);
      btn.removeEventListener('pointerleave', this._boundDpadUp);
    }
  }

  clearQueue() {
    this.queue.length = 0;
  }

  setDeadzone(px) {
    this.deadzone = Math.max(12, Number(px) || 28);
  }

  /**
   * Queue a direction change validated against the last queued direction
   * (or the snake's active direction when queue is empty).
   */
  enqueueDirection(dirName, currentDirection) {
    const nextDir = DIRECTIONS[dirName];
    if (!nextDir || !currentDirection) return false;

    const referenceDir = this.queue.length > 0
      ? this.queue[this.queue.length - 1]
      : currentDirection;

    if (nextDir.name === referenceDir.name || isOpposite(nextDir, referenceDir)) {
      return false;
    }

    if (this.queue.length >= this.maxQueueLength) {
      // Allow crisp steering by keeping the most recent intended turn if valid.
      const prevReference = this.queue.length > 1
        ? this.queue[this.queue.length - 2]
        : currentDirection;
      if (nextDir.name !== prevReference.name && !isOpposite(nextDir, prevReference)) {
        this.queue[this.queue.length - 1] = nextDir;
        this.onTurnAccepted(nextDir);
        return true;
      }
      return false;
    }

    this.queue.push(nextDir);
    this.onTurnAccepted(nextDir);
    return true;
  }

  consumeNextDirection() {
    return this.queue.length > 0 ? this.queue.shift() : null;
  }

  _handleKeyDown(event) {
    this.onUnlockAudio();

    const dirName = KEY_TO_DIR[event.code] || KEY_TO_DIR[event.key];
    if (dirName) {
      if (event.code.startsWith('Arrow')) {
        event.preventDefault();
      }
      if (event.repeat) return;
      if (this.isPlaying()) {
        this.onDirectionInput?.(dirName);
      }
      return;
    }

    if (event.code === 'Space' || event.code === 'KeyP' || event.key === 'p' || event.key === 'P') {
      event.preventDefault();
      if (!event.repeat) {
        this.onPauseToggle();
      }
      return;
    }

    if (event.code === 'Enter') {
      if (!event.repeat) {
        // Avoid double-triggering focused buttons via keyboard click + Enter listener.
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'BUTTON') return;
        event.preventDefault();
        this.onConfirm();
      }
      return;
    }

    if (event.code === 'KeyM' || event.key === 'm' || event.key === 'M') {
      if (!event.repeat) {
        this.onMuteToggle();
      }
    }
  }

  _isInteractiveTarget(target) {
    if (!target || typeof target.closest !== 'function') return false;
    return Boolean(target.closest('button, .hud, .overlay, .dpad'));
  }

  _handleTouchStart(event) {
    this.onUnlockAudio();

    if (!this.isPlaying()) return;
    if (this._isInteractiveTarget(event.target)) return;
    if (event.touches.length !== 1) return;

    const touch = event.changedTouches[0];
    this.activeTouchId = touch.identifier;
    this.touchStart = { x: touch.clientX, y: touch.clientY };
    this.touchTriggered = false;
  }

  _handleTouchMove(event) {
    if (!this.isPlaying()) return;
    if (!this.touchStart || this.activeTouchId === null) return;

    // Prevent pull-to-refresh and rubber-band page scrolling during gameplay.
    event.preventDefault();

    if (this.touchTriggered) return;

    const touch = Array.from(event.touches).find((t) => t.identifier === this.activeTouchId);
    if (!touch) return;

    const dx = touch.clientX - this.touchStart.x;
    const dy = touch.clientY - this.touchStart.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (Math.max(absX, absY) >= this.deadzone) {
      const dirName = absX >= absY
        ? (dx > 0 ? 'right' : 'left')
        : (dy > 0 ? 'down' : 'up');
      this.touchTriggered = true;
      this.onDirectionInput?.(dirName);
    }
  }

  _handleTouchEnd(event) {
    if (!this.touchStart || this.activeTouchId === null) return;

    const touch = Array.from(event.changedTouches).find((t) => t.identifier === this.activeTouchId);
    if (!touch) return;

    if (!this.touchTriggered && this.isPlaying()) {
      const dx = touch.clientX - this.touchStart.x;
      const dy = touch.clientY - this.touchStart.y;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (Math.max(absX, absY) >= this.deadzone) {
        const dirName = absX >= absY
          ? (dx > 0 ? 'right' : 'left')
          : (dy > 0 ? 'down' : 'up');
        this.onDirectionInput?.(dirName);
      }
    }

    this.activeTouchId = null;
    this.touchStart = null;
    this.touchTriggered = false;
  }

  _handleDpadDown(event) {
    event.preventDefault();
    event.stopPropagation();
    this.onUnlockAudio();

    const btn = event.currentTarget;
    btn.classList.add('is-active');

    const dirName = btn.dataset.dir;
    if (dirName && this.isPlaying()) {
      this.onDirectionInput?.(dirName);
    }
  }

  _handleDpadUp(event) {
    event.currentTarget.classList.remove('is-active');
  }
}
