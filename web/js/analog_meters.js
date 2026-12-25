// Slideable Mini Media Player / Dual Analog VU Meters Module
import { state } from './state.js';
import { BassEnvelope } from './bass_animation.js';

const SLIDE_STORAGE_KEY = 'htx_player_carousel_slide';
const TOTAL_SLIDES = 2;

let currentSlide = 0;
let bassNeedleAngle = -45;
let masterNeedleAngle = -45;
let bassBacklightOpacity = 0.2;
let masterBacklightOpacity = 0.2;
let lastFrameTime = null;
let metersRafId = null;
let requestMetersWake = null;
const bassMeterEnvelope = new BassEnvelope();

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function setSlide(index, track, dots, persist = true) {
  currentSlide = ((index % TOTAL_SLIDES) + TOTAL_SLIDES) % TOTAL_SLIDES;
  track.style.transform = `translateX(-${currentSlide * 100}%)`;
  dots.forEach((dot, idx) => {
    dot.classList.toggle('is-active', idx === currentSlide);
  });
  if (persist) {
    try {
      localStorage.setItem(SLIDE_STORAGE_KEY, String(currentSlide));
    } catch (_) {
      // Ignore storage errors in restricted webview contexts
    }
  }
  if (currentSlide === 1 && requestMetersWake) {
    requestMetersWake();
  }
}

export function initPlayerCarouselAndMeters() {
  const card = document.getElementById('player-card');
  const track = document.getElementById('player-carousel-track');
  if (!card || !track) return;

  const dots = Array.from(card.querySelectorAll('.player-slide-dot'));
  const prevBtn = document.getElementById('player-slide-prev');
  const nextBtn = document.getElementById('player-slide-next');

  // Restore last active slide
  try {
    const saved = parseInt(localStorage.getItem(SLIDE_STORAGE_KEY) || '0', 10);
    if (!Number.isNaN(saved) && saved >= 0 && saved < TOTAL_SLIDES) {
      setSlide(saved, track, dots, false);
    }
  } catch (_) {
    setSlide(0, track, dots, false);
  }

  // Dot click navigation
  dots.forEach((dot) => {
    dot.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = parseInt(dot.dataset.slide || '0', 10);
      setSlide(idx, track, dots);
    });
  });

  // Arrow buttons
  if (prevBtn) {
    prevBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setSlide(currentSlide - 1, track, dots);
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setSlide(currentSlide + 1, track, dots);
    });
  }

  // Pointer drag / touch swipe
  let isPointerDown = false;
  let hasDragged = false;
  let startX = 0;
  let deltaX = 0;
  let pointerId = null;

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest('button, input, a')) return;
    isPointerDown = true;
    hasDragged = false;
    startX = e.clientX;
    deltaX = 0;
    pointerId = e.pointerId;
    card.setPointerCapture?.(pointerId);
    track.classList.add('is-dragging');
    if (requestMetersWake) requestMetersWake();
  };

  const onPointerMove = (e) => {
    if (!isPointerDown) return;
    deltaX = e.clientX - startX;
    if (Math.abs(deltaX) > 6) hasDragged = true;
    const width = card.clientWidth || 1;
    let effectiveDelta = deltaX;
    // Slight rubber-band resistance at edges
    if ((currentSlide === 0 && deltaX > 0) || (currentSlide === TOTAL_SLIDES - 1 && deltaX < 0)) {
      effectiveDelta = deltaX * 0.25;
    }
    const baseOffset = -currentSlide * width;
    track.style.transform = `translateX(${baseOffset + effectiveDelta}px)`;
  };

  const endDrag = () => {
    if (!isPointerDown) return;
    isPointerDown = false;
    track.classList.remove('is-dragging');
    const width = card.clientWidth || 1;
    const threshold = Math.min(60, width * 0.14);

    if (hasDragged && deltaX < -threshold && currentSlide < TOTAL_SLIDES - 1) {
      setSlide(currentSlide + 1, track, dots);
    } else if (hasDragged && deltaX > threshold && currentSlide > 0) {
      setSlide(currentSlide - 1, track, dots);
    } else {
      setSlide(currentSlide, track, dots, false);
    }
    deltaX = 0;
    try {
      if (pointerId !== null) card.releasePointerCapture?.(pointerId);
    } catch (_) {
      // Ignore
    }
    pointerId = null;
  };

  card.addEventListener('pointerdown', onPointerDown);
  card.addEventListener('pointermove', onPointerMove);
  card.addEventListener('pointerup', endDrag);
  card.addEventListener('pointercancel', endDrag);

  // Horizontal mouse wheel / trackpad swipe (or Shift + vertical wheel)
  let wheelCooldown = 0;
  card.addEventListener('wheel', (e) => {
    const horizontalDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
    if (Math.abs(horizontalDelta) < 12) return;
    const now = performance.now();
    if (now < wheelCooldown) return;
    e.preventDefault();
    wheelCooldown = now + 350;
    if (horizontalDelta > 0) {
      setSlide(currentSlide + 1, track, dots);
    } else {
      setSlide(currentSlide - 1, track, dots);
    }
  }, { passive: false });

  // Live Analog Meters Animation Loop
  const bassNeedle = document.getElementById('ammeter-needle');
  const bassBacklight = document.getElementById('bass-backlight');
  const bassValEl = document.getElementById('meter-bass-val');
  const bassStateEl = document.getElementById('meter-bass-state');

  const masterNeedle = document.getElementById('master-needle');
  const masterBacklight = document.getElementById('master-backlight');
  const masterValEl = document.getElementById('meter-master-val');
  const masterStateEl = document.getElementById('meter-master-state');

  let lastTextUpdate = 0;

  function animateMeters(now) {
    if (document.hidden || (currentSlide !== 1 && !isPointerDown)) {
      metersRafId = null;
      lastFrameTime = null;
      return;
    }

    const dt = lastFrameTime === null ? 1 / 60 : Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
      const muted = !!state.isSystemMuted;
      const masterGain = clamp((state.volumes?.master ?? 100) / 100, 0, 1);
      const subGain = clamp((state.volumes?.subwoofer ?? 100) / 100, 0, 1);

      // 1. Subwoofer LFE Energy
      const measuredBass = bassMeterEnvelope.update(state.bass || {}, now, muted);
      const hasFreshBass = state.bass && state.bass.available && (now - state.bass.updatedAt) < 300;
      const fallbackSub = muted ? 0 : Math.max(
        state.channelPeaks?.subwoofer || 0,
        (state.windowsAudioPeak || 0) * 0.65
      );
      const rawBassLevel = hasFreshBass ? Math.max(measuredBass.level, measuredBass.kick * 0.85) : fallbackSub;
      const bassLevel = clamp(rawBassLevel * subGain * masterGain, 0, 1);

      // 2. Master 5.1 Output Peak
      const localPlayHint = window.mediaPlayerIsPlaying ? (0.12 + Math.sin(now / 190) * 0.05) : 0;
      const rawMasterPeak = muted ? 0 : Math.max(state.windowsAudioPeak || 0, localPlayHint);
      const masterLevel = clamp(rawMasterPeak * masterGain, 0, 1);

      // Ballistic needle physics: snappy attack, smooth hydraulic release
      const targetBassAngle = -45 + bassLevel * 90;
      const bassTau = targetBassAngle > bassNeedleAngle ? 0.045 : 0.16;
      bassNeedleAngle += (targetBassAngle - bassNeedleAngle) * (1 - Math.exp(-dt / bassTau));

      const targetMasterAngle = -45 + masterLevel * 90;
      const masterTau = targetMasterAngle > masterNeedleAngle ? 0.05 : 0.18;
      masterNeedleAngle += (targetMasterAngle - masterNeedleAngle) * (1 - Math.exp(-dt / masterTau));

      // Backlight warmth tracks level
      const targetBassGlow = muted ? 0.12 : 0.20 + bassLevel * 0.78;
      bassBacklightOpacity += (targetBassGlow - bassBacklightOpacity) * (1 - Math.exp(-dt / 0.09));

      const targetMasterGlow = muted ? 0.12 : 0.20 + masterLevel * 0.78;
      masterBacklightOpacity += (targetMasterGlow - masterBacklightOpacity) * (1 - Math.exp(-dt / 0.09));

      if (bassNeedle) {
        bassNeedle.setAttribute('transform', `rotate(${bassNeedleAngle.toFixed(2)}, 200, 290)`);
      }
      if (bassBacklight) {
        bassBacklight.setAttribute('opacity', bassBacklightOpacity.toFixed(3));
      }
      if (masterNeedle) {
        masterNeedle.setAttribute('transform', `rotate(${masterNeedleAngle.toFixed(2)}, 200, 290)`);
      }
      if (masterBacklight) {
        masterBacklight.setAttribute('opacity', masterBacklightOpacity.toFixed(3));
      }

      // Throttle digital readouts to ~10 Hz so text stays crisp and calm
      if (now - lastTextUpdate > 100) {
        lastTextUpdate = now;

        const normBass = clamp((bassNeedleAngle + 45) / 90, 0, 1);
        const amps = (normBass * 10).toFixed(1);
        if (bassValEl) bassValEl.textContent = `${amps} A`;
        if (bassStateEl) {
          if (muted) bassStateEl.textContent = 'MUTED';
          else if (normBass >= 0.78) bassStateEl.textContent = 'HEAVY PEAK';
          else if (normBass >= 0.35) bassStateEl.textContent = 'LFE ACTIVE';
          else if (normBass >= 0.05) bassStateEl.textContent = 'SUB SIGNAL';
          else bassStateEl.textContent = 'LOW-END IDLE';
        }

        const normMaster = clamp((masterNeedleAngle + 45) / 90, 0, 1);
        if (masterValEl) {
          if (muted || normMaster < 0.008) {
            masterValEl.textContent = '-INF dB';
          } else {
            const db = Math.max(-48, Math.min(3, 20 * Math.log10(normMaster) + 3));
            masterValEl.textContent = `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
          }
        }
        if (masterStateEl) {
          if (muted) masterStateEl.textContent = 'OUTPUT MUTED';
          else if (normMaster >= 0.8) masterStateEl.textContent = 'HOT / LIMITER';
          else if (normMaster >= 0.28) masterStateEl.textContent = '5.1 LIVE OUT';
          else if (normMaster >= 0.04) masterStateEl.textContent = 'SIGNAL LOW';
          else masterStateEl.textContent = 'OUTPUT STANDBY';
        }
      }

    metersRafId = requestAnimationFrame(animateMeters);
  }

  requestMetersWake = () => {
    if (!document.hidden && metersRafId === null && (currentSlide === 1 || isPointerDown)) {
      lastFrameTime = null;
      metersRafId = requestAnimationFrame(animateMeters);
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) requestMetersWake();
  });

  if (currentSlide === 1) {
    requestMetersWake();
  }
}
