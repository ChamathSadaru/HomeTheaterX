// Main Coordinator / Bootstrap Module
import { apiGet, apiPost, showToast } from './api.js';
import { BassEnvelope } from './bass_animation.js';
import { state, ids, channelIndexMap, setUserDragging, lockPollFor } from './state.js';
import { initOscilloscope, visualizerState } from './visualizer.js';
import { initRoomCalibrations, applyCalibrationUI } from './calibration.js';
import { initWebSocket, sendWsMessage, isWsConnected } from './ws.js';
import { initUpdater } from './updater.js';
import { initBluetooth } from './bluetooth.js';
import { initChannelScopes, setupAllHighDpiCanvases } from './channel_scopes.js';
import { initPlayerCarouselAndMeters } from './analog_meters.js';
import {
  initDdlToggle,
  initEightdRotation,
  initSpeakerSoloHandlers,
  initSpeakerChannelMuting,
  initSubwooferLockOverlay,
  initAcousticPresets,
  updateAllFadersUI,
  updateFaderUI,
  updateMasterUI,
  sendChannelVolume,
  sendMasterVolume,
  saveUserPreset,
  resetBalance,
  runSequentialSweep,
  highlightPreset,
  applySoloVisuals,
  applySubwooferBassManagementVisuals,
  updateDdlButtonUI,
  initFilterPresets,
  updatePresetButtonsUI
} from './audio_effects.js';

// Expose updateAppStatus globally so helper files can query it
window.updateAppStatus = updateAppStatus;

// Receiver Console state and tracks
export const avrTracks = [
  { title: "Quantum Solace (Overture)", artist: "David Arnold", bpm: 110, duration: "3:42" },
  { title: "GoldenEye (Theme)", artist: "Tina Turner", bpm: 92, duration: "4:46" },
  { title: "Skyfall", artist: "Adele", bpm: 76, duration: "4:48" },
  { title: "No Time To Die", artist: "Billie Eilish", bpm: 74, duration: "4:02" },
  { title: "Another Way To Die", artist: "Jack White & Alicia Keys", bpm: 138, duration: "4:23" },
  { title: "Writing's On The Wall", artist: "Sam Smith", bpm: 66, duration: "4:38" },
  { title: "The Writing's On The Wall", artist: "OK Go", bpm: 104, duration: "3:18" }
];

export const avrState = {
  power: true,
  source: 'OPTICAL', // 'BLU-RAY', 'BLUETOOTH', 'FM-RADIO', 'OPTICAL'
  equalizer: 'FLAT', // 'FLAT', 'CINEMA', 'MUSIC', 'BASS-PRO'
  discTrayOpen: false,
  isPlaying: false,
  currentTrackIndex: 0,
  trackPosition: 0,
  playInterval: null
};

// Expose avrState on window so visualizer.js can query it
window.avrState = avrState;

function trackDurationToSeconds(duration) {
  const parts = duration.split(':');
  return parseInt(parts[0]) * 60 + parseInt(parts[1]);
}

function formatSeconds(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

export function updateAVRConsoleUI() {
  const powerBtn = document.getElementById("avr-power-btn");
  const powerStatus = document.getElementById("avr-power-status");
  const screen = document.getElementById("avr-screen");
  const screenOn = document.getElementById("avr-screen-on");
  const screenOff = document.getElementById("avr-screen-off");
  const bottomPanel = document.getElementById("avr-bottom-panel");
  const volumeText = document.getElementById("avr-volume-text");
  const dialIndicator = document.getElementById("avr-dial-indicator");
  const volumeDial = document.getElementById("avr-volume-dial");

  if (!powerBtn) return;

  if (avrState.power) {
    powerBtn.className = "group w-14 h-14 rounded-full flex items-center justify-center border-2 border-amber-500/80 text-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.35)] scale-102 bg-zinc-950 transition-all duration-300 cursor-pointer active:scale-95";
    powerStatus.innerText = "POWER ACTIVE";
    powerStatus.className = "text-[10px] font-bold mt-1 text-amber-500 uppercase tracking-widest";

    screen.className = "w-full min-h-[105px] bg-black rounded-2xl border border-amber-500/20 p-4 flex flex-col justify-between shadow-inner relative transition-all duration-500 shadow-[inset_0_0_15px_rgba(245,158,11,0.03)]";
    screenOn.classList.remove("hidden");
    screenOff.classList.add("hidden");
    bottomPanel.classList.remove("hidden");
    bottomPanel.style.display = "flex";

    const masterVol = state.volumes["master"];
    volumeText.innerText = state.isSystemMuted ? "MUTE" : masterVol + "%";
    volumeText.className = "text-xl font-mono font-extrabold tracking-wider mt-1 text-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.2)]";
    dialIndicator.className = "absolute top-1 w-1 h-2 rounded-full bg-amber-500 shadow-[0_0_5px_#f59e0b] transition-colors duration-300";

    const rotation = (masterVol / 100) * 270 - 135;
    volumeDial.style.transform = `rotate(${rotation}deg)`;
    volumeDial.className = "w-16 h-16 rounded-full bg-gradient-to-tr from-zinc-950 via-zinc-900 to-zinc-800 border-2 border-zinc-700 shadow-xl flex items-center justify-center relative cursor-pointer select-none transition-all duration-300 hover:border-amber-500/50";

    const dispSource = document.getElementById("avr-disp-source");
    if (dispSource) dispSource.innerText = avrState.source;

    const dispSurround = document.getElementById("avr-disp-surround");
    const dispBoost = document.getElementById("avr-disp-boost");

    if (dispSurround) {
      if (avrState.source === "BLU-RAY" || avrState.source === "OPTICAL") {
        dispSurround.className = "text-amber-500";
      } else {
        dispSurround.className = "text-zinc-700";
      }
    }
    if (dispBoost) {
      if (avrState.equalizer === "BASS-PRO") {
        dispBoost.className = "text-amber-500";
      } else {
        dispBoost.className = "text-zinc-700";
      }
    }

    const dispTitle = document.getElementById("avr-disp-title");
    const dispArtist = document.getElementById("avr-disp-artist");
    const dispProgress = document.getElementById("avr-disp-progress");
    const dispCurrentTime = document.getElementById("avr-disp-current-time");
    const dispDuration = document.getElementById("avr-disp-duration");

    const progressContainer = document.getElementById("avr-progress-container");
    const avrCanvas = document.getElementById("avr-vis-canvas");
    if (avrState.source === "OPTICAL") {
      if (progressContainer) progressContainer.classList.add("hidden");
      if (avrCanvas) avrCanvas.classList.remove("hidden");
    } else {
      if (progressContainer) progressContainer.classList.remove("hidden");
      if (avrCanvas) avrCanvas.classList.add("hidden");
    }

    if (avrState.source === "BLU-RAY") {
      const track = avrTracks[avrState.currentTrackIndex];
      dispTitle.innerText = avrState.isPlaying ? track.title.toUpperCase() : "BLU-RAY READY";
      dispArtist.innerText = avrState.isPlaying ? `${track.artist} | ${track.bpm} BPM` : "INSERT BLU-RAY DISC";

      const trackSecs = trackDurationToSeconds(track.duration);
      const pct = (avrState.trackPosition / trackSecs) * 100;
      dispProgress.style.width = pct + "%";
      dispCurrentTime.innerText = formatSeconds(avrState.trackPosition);
      dispDuration.innerText = track.duration;
    } else if (avrState.source === "BLUETOOTH") {
      const winTitle = document.getElementById("player-title") ? document.getElementById("player-title").innerText : "NO ACTIVE MEDIA";
      const winArtist = document.getElementById("player-artist") ? document.getElementById("player-artist").innerText : "PAIR BLUETOOTH SOURCE";

      dispTitle.innerText = winTitle.toUpperCase();
      dispArtist.innerText = winArtist.toUpperCase();

      const winProgress = document.getElementById("player-progress");
      dispProgress.style.width = winProgress ? winProgress.style.width : "0%";

      const winCurrentTime = document.getElementById("player-current-time");
      const winDuration = document.getElementById("player-duration");
      dispCurrentTime.innerText = winCurrentTime ? winCurrentTime.innerText : "0:00";
      dispDuration.innerText = winDuration ? winDuration.innerText : "0:00";
    } else if (avrState.source === "FM-RADIO") {
      dispTitle.innerText = "FM 102.5 MHz";
      dispArtist.innerText = "SAMSUNG RDS FM TUNER";
      dispProgress.style.width = "40%";
      dispCurrentTime.innerText = "STEREO";
      dispDuration.innerText = "SIGNAL MAX";
    } else if (avrState.source === "OPTICAL") {
      const winTitle = document.getElementById("player-title") ? document.getElementById("player-title").innerText : "";
      const winArtist = document.getElementById("player-artist") ? document.getElementById("player-artist").innerText : "";
      const hasActiveMedia = winTitle && winTitle !== "No Active Media";

      if (hasActiveMedia) {
        dispTitle.innerText = winTitle.toUpperCase();
        dispArtist.innerText = winArtist.toUpperCase();
      } else {
        dispTitle.innerText = "PCM DIGITAL INPUT";
        dispArtist.innerText = "WAITING FOR OPTICAL LOCK...";
      }

      dispCurrentTime.innerText = "96 KHZ";
      dispDuration.innerText = "24 BIT";
    }

    const trayPanel = document.getElementById("avr-tray-panel");
    if (avrState.source === "BLU-RAY") {
      trayPanel.classList.remove("hidden");
      trayPanel.style.display = "flex";

      const ejectBtn = document.getElementById("avr-btn-eject");
      const txtTray = document.getElementById("avr-txt-tray");
      const lblEject = document.getElementById("avr-lbl-eject");

      if (avrState.discTrayOpen) {
        ejectBtn.className = "p-2 rounded-lg border border-yellow-500/40 bg-yellow-500/10 text-yellow-400 shadow-[0_0_8px_rgba(234,179,8,0.1)] flex items-center gap-2 text-[10px] font-mono font-bold uppercase transition-all cursor-pointer";
        txtTray.innerText = "💿 Tray Ejected. Drop a sound disc in!";
        lblEject.innerText = "Close Disc Tray";
      } else {
        ejectBtn.className = "p-2 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white flex items-center gap-2 text-[10px] font-mono font-bold uppercase transition-all cursor-pointer";
        txtTray.innerText = "💿 Blu-Ray Disc nested inside slot drive.";
        lblEject.innerText = "Eject / Insert Disc";
      }

      const playIcon = document.getElementById("avr-icon-play");
      const playBtn = document.getElementById("avr-btn-play");
      if (avrState.isPlaying) {
        playIcon.className = "fa-solid fa-square text-[10px]";
        playBtn.className = "p-2 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-500 flex items-center justify-center cursor-pointer";
      } else {
        playIcon.className = "fa-solid fa-play text-[10px]";
        playBtn.className = "p-2 rounded-full border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer";
      }

      const trackIdxLbl = document.getElementById("avr-lbl-track-idx");
      if (trackIdxLbl) trackIdxLbl.innerText = avrState.currentTrackIndex + 1;
    } else {
      trayPanel.classList.add("hidden");
      trayPanel.style.display = "none";
    }

    const sourcesMap = {
      'BLU-RAY': 'avr-src-bluray',
      'BLUETOOTH': 'avr-src-bluetooth',
      'FM-RADIO': 'avr-src-fm',
      'OPTICAL': 'avr-src-optical'
    };

    Object.keys(sourcesMap).forEach(srcKey => {
      const btn = document.getElementById(sourcesMap[srcKey]);
      if (btn) {
        if (avrState.source === srcKey) {
          btn.className = "avr-src-btn px-3 py-1.5 rounded-lg text-[10px] font-mono font-bold tracking-wider flex items-center gap-1.5 border border-amber-500/50 bg-amber-500/10 text-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.15)] transition-all cursor-pointer";
        } else {
          btn.className = "avr-src-btn px-3 py-1.5 rounded-lg text-[10px] font-mono font-bold tracking-wider flex items-center gap-1.5 border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200 transition-all cursor-pointer";
        }
      }
    });

    const eqMap = {
      'FLAT': 'avr-eq-flat',
      'CINEMA': 'avr-eq-cinema',
      'MUSIC': 'avr-eq-music',
      'BASS-PRO': 'avr-eq-basspro'
    };

    Object.keys(eqMap).forEach(eqKey => {
      const btn = document.getElementById(eqMap[eqKey]);
      if (btn) {
        if (avrState.equalizer === eqKey) {
          btn.className = "avr-eq-btn px-2.5 py-1 rounded-md text-[9px] font-mono font-bold tracking-wider border border-white/20 bg-white/10 text-white shadow-md transition-all cursor-pointer";
        } else {
          btn.className = "avr-eq-btn px-2.5 py-1 rounded-md text-[9px] font-mono font-bold tracking-wider border border-zinc-800/80 bg-zinc-900/50 text-zinc-500 hover:text-zinc-300 transition-all cursor-pointer";
        }
      }
    });

  } else {
    powerBtn.className = "group w-14 h-14 rounded-full flex items-center justify-center border-2 border-zinc-700 text-zinc-500 hover:text-zinc-400 bg-gradient-to-b from-zinc-800 to-zinc-900 transition-all duration-300 cursor-pointer active:scale-95";
    powerStatus.innerText = "STANDBY MODE";
    powerStatus.className = "text-[10px] font-bold mt-1 text-zinc-600 uppercase tracking-widest";

    screen.className = "w-full min-h-[105px] bg-black rounded-2xl border border-zinc-850 p-4 flex flex-col justify-between shadow-inner relative transition-all duration-500";
    screenOn.classList.add("hidden");
    screenOff.classList.remove("hidden");
    bottomPanel.classList.add("hidden");
    bottomPanel.style.display = "none";

    volumeText.innerText = "OFF";
    volumeText.className = "text-xl font-extrabold tracking-wider mt-1 text-zinc-600";
    dialIndicator.className = "absolute top-1 w-1 h-2 rounded-full bg-zinc-700 transition-colors duration-300";

    volumeDial.style.transform = "rotate(-135deg)";
    volumeDial.className = "w-16 h-16 rounded-full bg-gradient-to-tr from-zinc-950 via-zinc-900 to-zinc-800 border-2 border-zinc-800 shadow-xl flex items-center justify-center relative cursor-pointer select-none transition-all duration-300";

    const progressContainer = document.getElementById("avr-progress-container");
    const avrCanvas = document.getElementById("avr-vis-canvas");
    if (progressContainer) progressContainer.classList.remove("hidden");
    if (avrCanvas) avrCanvas.classList.add("hidden");
  }
}

// Expose updateAVRConsoleUI globally so fader updates can invoke it
window.updateAVRConsoleUI = updateAVRConsoleUI;

function handleVolumeScroll(delta) {
  if (!avrState.power) return;
  const currentVol = state.volumes["master"];
  const newVol = Math.max(0, Math.min(100, currentVol + delta));

  state.volumes["master"] = newVol;
  updateMasterUI(newVol);
  sendMasterVolume(newVol);
  saveUserPreset();

  const rotation = (newVol / 100) * 270 - 135;
  const dial = document.getElementById("avr-volume-dial");
  if (dial) dial.style.transform = `rotate(${rotation}deg)`;

  const volumeText = document.getElementById("avr-volume-text");
  if (volumeText) volumeText.innerText = state.isSystemMuted ? "MUTE" : newVol + "%";
}

async function applyAVREQ(eq) {
  if (!avrState.power) return;
  avrState.equalizer = eq;
  updateAVRConsoleUI();

  const eqProfileMap = {
    'FLAT': 'Night',
    'CINEMA': 'Movie',
    'MUSIC': 'Music',
    'BASS-PRO': 'Game'
  };
  const targetProfile = eqProfileMap[eq];
  showToast("AVR Equalizer Sync", `Applying ${eq} sound profile configurations...`, "brand-blue");

  const res = await apiPost("/api/profile/apply", { profile: targetProfile });
  if (res && res.status === "success") {
    state.settings.active_profile = targetProfile;
    highlightPreset(targetProfile);
    lockPollFor(500);

    if (res.master !== undefined && res.master !== null) {
      animateMasterTo(res.master, 220);
    }

    ids.forEach(id => {
      const idx = channelIndexMap[id];
      if (res.channels && res.channels[idx] !== undefined) {
        const targetVal = res.channels[idx];
        animateFaderTo(id, targetVal, 220);
      }
    });
  }
}

function initReceiverConsole() {
  const powerBtn = document.getElementById("avr-power-btn");
  if (!powerBtn) return;

  powerBtn.addEventListener("click", () => {
    avrState.power = !avrState.power;
    if (!avrState.power) {
      avrState.isPlaying = false;
      if (avrState.playInterval) clearInterval(avrState.playInterval);
      avrState.playInterval = null;
    }
    updateAVRConsoleUI();
    showToast(avrState.power ? "AVR Console Active" : "AVR Console Standby", avrState.power ? "Receiver physical control plate booted." : "Receiver placed in low-power standby mode.", avrState.power ? "brand-blue" : "brand-amber");
  });

  const sourcesMap = {
    'avr-src-bluray': 'BLU-RAY',
    'avr-src-bluetooth': 'BLUETOOTH',
    'avr-src-fm': 'FM-RADIO',
    'avr-src-optical': 'OPTICAL'
  };

  Object.keys(sourcesMap).forEach(btnId => {
    const btn = document.getElementById(btnId);
    if (btn) {
      btn.addEventListener("click", () => {
        if (!avrState.power) return;
        const src = sourcesMap[btnId];
        avrState.source = src;
        avrState.trackPosition = 0;

        if (src !== 'BLU-RAY') {
          avrState.isPlaying = false;
          if (avrState.playInterval) clearInterval(avrState.playInterval);
          avrState.playInterval = null;
        }
        updateAVRConsoleUI();
        showToast("AVR Source Selected", `Receiver input source set to ${src}`, "brand-blue");
      });
    }
  });

  const eqMap = {
    'avr-eq-flat': 'FLAT',
    'avr-eq-cinema': 'CINEMA',
    'avr-eq-music': 'MUSIC',
    'avr-eq-basspro': 'BASS-PRO'
  };

  Object.keys(eqMap).forEach(btnId => {
    const btn = document.getElementById(btnId);
    if (btn) {
      btn.addEventListener("click", () => applyAVREQ(eqMap[btnId]));
    }
  });

  const ejectBtn = document.getElementById("avr-btn-eject");
  if (ejectBtn) {
    ejectBtn.addEventListener("click", () => {
      if (!avrState.power || avrState.source !== "BLU-RAY" || avrState.discTrayOpen) return;
      avrState.discTrayOpen = !avrState.discTrayOpen;
      if (avrState.discTrayOpen) {
        avrState.isPlaying = false;
        if (avrState.playInterval) clearInterval(avrState.playInterval);
        avrState.playInterval = null;
      }
      updateAVRConsoleUI();
      showToast(avrState.discTrayOpen ? "Disc Ejected" : "Disc Loaded", avrState.discTrayOpen ? "Tray open. Sound disc removed." : "Disc inserted. Initializing audio stream...", "brand-blue");
    });
  }

  const playBtn = document.getElementById("avr-btn-play");
  if (playBtn) {
    playBtn.addEventListener("click", () => {
      if (!avrState.power || avrState.source !== "BLU-RAY" || avrState.discTrayOpen) return;
      avrState.isPlaying = !avrState.isPlaying;

      if (avrState.isPlaying) {
        avrState.playInterval = setInterval(() => {
          const track = avrTracks[avrState.currentTrackIndex];
          const maxSecs = trackDurationToSeconds(track.duration);

          avrState.trackPosition++;
          if (avrState.trackPosition >= maxSecs) {
            avrState.trackPosition = 0;
            avrState.currentTrackIndex = (avrState.currentTrackIndex + 1) % avrTracks.length;
          }
          updateAVRConsoleUI();
        }, 1000);
      } else {
        if (avrState.playInterval) clearInterval(avrState.playInterval);
        avrState.playInterval = null;
      }
      updateAVRConsoleUI();
    });
  }

  const nextBtn = document.getElementById("avr-btn-next");
  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      if (!avrState.power || avrState.source !== "BLU-RAY" || avrState.discTrayOpen) return;
      avrState.trackPosition = 0;
      avrState.currentTrackIndex = (avrState.currentTrackIndex + 1) % avrTracks.length;
      updateAVRConsoleUI();
    });
  }

  const volumeDial = document.getElementById("avr-volume-dial");
  if (volumeDial) {
    volumeDial.addEventListener("click", () => handleVolumeScroll(5));
    volumeDial.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      handleVolumeScroll(-5);
    });
  }

  updateAVRConsoleUI();
}

function initSettingsView() {
  const crossoverSelect = document.getElementById("set-crossover");
  if (crossoverSelect) {
    crossoverSelect.addEventListener("change", (e) => {
      const val = e.target.value;
      state.crossoverVal = `${val} Hz`;

      const crossoverDisplay = document.getElementById("infoCrossoverVal");
      if (crossoverDisplay) crossoverDisplay.innerText = state.crossoverVal;
      showToast("Crossover Updated", `LFE low-pass cutoff filter set to ${val} Hz.`, "brand-blue");
    });
  }
}

async function refreshDevices() {
  const icon = document.getElementById("iconRefresh");
  if (icon) icon.classList.add("fa-spin");

  const data = await apiGet("/api/devices");
  if (icon) icon.classList.remove("fa-spin");

  if (!data) return;

  const selector = document.getElementById("deviceSelector");
  if (selector) {
    selector.innerHTML = "";

    if (data.devices && data.devices.length > 0) {
      data.devices.forEach(dev => {
        const opt = document.createElement("option");
        opt.value = dev;
        opt.textContent = dev;
        if (dev === data.active_device) {
          opt.selected = true;
        }
        selector.appendChild(opt);
      });
      showToast("Audio Devices Loaded", "System output hardware configurations synced.", "brand-blue");
      updateAppStatus();
    } else {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No Devices Detected";
      opt.disabled = true;
      opt.selected = true;
      selector.appendChild(opt);
      showToast("Hardware Warning", "No active output devices found.", "brand-amber");
    }
  } else {
    updateAppStatus();
  }
}

async function onDeviceSelected() {
  const selector = document.getElementById("deviceSelector");
  if (!selector) return;
  const res = await apiPost("/api/select_device", { device: selector.value });
  if (res && res.status === "success") {
    showToast("Output Updated", `Active output device set to ${selector.value}`, "brand-blue");
    updateAppStatus();
  }
}

export function applyVolumeStatus(data) {
  if (!data) return;
  if (state.startupAnimating || state.isUserDragging || state.sweepActive) return;
  if (Date.now() < state.pollLockUntil) return;

  if (typeof data.master === "number") {
    state.volumes["master"] = data.master;
    const masterSlider = document.getElementById("slider-master");
    if (masterSlider) masterSlider.value = data.master;
  }

  if (typeof data.muted === "boolean") {
    state.isSystemMuted = data.muted;
    const sysMuteBtn = document.getElementById("mute-btn");
    const muteIcon = document.getElementById("muteIcon");
    if (sysMuteBtn) {
      if (state.isSystemMuted) {
        sysMuteBtn.className = "w-10 h-10 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg shadow-red-950/40 border border-red-500/20 transition-all cursor-pointer";
        if (muteIcon) muteIcon.className = "fa-solid fa-volume-xmark text-xs";
      } else {
        sysMuteBtn.className = "w-10 h-10 rounded-full bg-zinc-950 hover:bg-zinc-900 border border-zinc-850 text-zinc-300 flex items-center justify-center shadow-lg transition-all cursor-pointer";
        if (muteIcon) muteIcon.className = "fa-solid fa-volume-high text-xs";
      }
    }
  }

  if (data.channels) {
    ids.forEach(id => {
      const idx = channelIndexMap[id];
      if (data.channels[idx] !== undefined) {
        const val = data.channels[idx];
        state.volumes[id] = val;
        const slider = document.getElementById(`slider-${id}`);
        if (slider) slider.value = val;

        const muteIcon = document.getElementById("mute-icon-" + id);
        if (muteIcon) {
          if (val === 0) {
            muteIcon.className = "fa-solid fa-volume-xmark text-[8px] text-red-500";
          } else {
            muteIcon.className = "fa-solid fa-volume-high text-[8px] text-zinc-650";
          }
        }
      }
    });
  }

  updateAllFadersUI();
}

async function pollVolumeChanges() {
  if (isWsConnected()) return;
  if (state.startupAnimating || state.isUserDragging || state.sweepActive) return;
  if (Date.now() < state.pollLockUntil) return;
  updateAppStatus();
}

async function updateAppStatus() {
  const data = await apiGet("/api/status");
  if (!data || data.status !== "success") return;

  state.channelCount = data.channel_count;
  state.isSystemMuted = data.muted;
  state.currentDeviceName = data.active_device;

  const sysMuteBtn = document.getElementById("mute-btn");
  const muteIcon = document.getElementById("muteIcon");
  if (sysMuteBtn) {
    if (state.isSystemMuted) {
      sysMuteBtn.className = "w-10 h-10 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg shadow-red-950/40 border border-red-500/20 transition-all cursor-pointer";
      if (muteIcon) muteIcon.className = "fa-solid fa-volume-xmark text-xs";
    } else {
      sysMuteBtn.className = "w-10 h-10 rounded-full bg-zinc-950 hover:bg-zinc-900 border border-zinc-850 text-zinc-300 flex items-center justify-center shadow-lg transition-all cursor-pointer";
      if (muteIcon) muteIcon.className = "fa-solid fa-volume-high text-xs";
    }
  }

  const isStereo = state.channelCount === 2;
  const sysMode = document.getElementById("systemMode");
  if (sysMode) {
    const fs = document.getElementById("formatSelector");
    if (fs) {
      if (fs.value === "dolby-digital") {
        sysMode.innerText = "Dolby Digital Live 5.1";
      } else if (fs.value === "24-48000") {
        sysMode.innerText = isStereo ? "Stereo 24-bit / 48kHz" : "24-bit / 48kHz PCM";
      } else if (fs.value === "24-44100") {
        sysMode.innerText = isStereo ? "Stereo 24-bit / 44.1kHz" : "24-bit / 44.1kHz PCM";
      } else if (fs.value === "16-48000") {
        sysMode.innerText = isStereo ? "Stereo 16-bit / 48kHz" : "16-bit / 48kHz PCM";
      } else if (fs.value === "16-44100") {
        sysMode.innerText = isStereo ? "Stereo 16-bit / 44.1kHz" : "16-bit / 44.1kHz CD";
      } else if (fs.value === "16-32000") {
        sysMode.innerText = isStereo ? "Stereo 16-bit / 32kHz" : "16-bit / 32kHz FM";
      }
    } else {
      sysMode.innerText = isStereo ? "Stereo 2.0 Mode" : "Dolby Digital for a Hometheater";
    }
  }

  if (!state.startupAnimating && !state.isUserDragging && Date.now() >= state.pollLockUntil) {
    state.volumes["master"] = data.master_volume;
    const masterSlider = document.getElementById("slider-master");
    if (masterSlider) masterSlider.value = data.master_volume;
  }

  ids.forEach(id => {
    const isInactive = isStereo && (id === "center" || id === "subwoofer" || id === "surroundL" || id === "surroundR");
    const card = document.getElementById(`card-${id}`);
    const slider = document.getElementById(`slider-${id}`);

    if (card) {
      if (isInactive) {
        card.classList.add("opacity-25", "pointer-events-none");
      } else {
        card.classList.remove("opacity-25", "pointer-events-none");
      }
    }

    if (slider && !state.startupAnimating && !state.isUserDragging && Date.now() >= state.pollLockUntil) {
      const idx = channelIndexMap[id];
      if (data.channel_volumes && data.channel_volumes[idx] !== undefined) {
        const val = data.channel_volumes[idx];
        state.volumes[id] = val;
        slider.value = val;

        const muteIcon = document.getElementById("mute-icon-" + id);
        if (muteIcon) {
          if (val === 0) {
            muteIcon.className = "fa-solid fa-volume-xmark text-[8px] text-red-500";
          } else {
            muteIcon.className = "fa-solid fa-volume-high text-[8px] text-zinc-650";
          }
        }
      }
    }
  });

  updateAllFadersUI();
  syncTopologyIfNeeded(isStereo, data.active_device);

  if (data.solo) {
    const changed = data.solo.active !== state.solo.active || data.solo.channel !== state.solo.channel;
    state.solo = { active: !!data.solo.active, channel: data.solo.channel };
    if (changed) applySoloVisuals();
  }

  if (data.bass_management !== undefined) {
    const changed = data.bass_management !== state.bassManagementActive;
    state.bassManagementActive = data.bass_management;
    if (changed) applySubwooferBassManagementVisuals();
  }

  if (data.ddl_active !== undefined) {
    state.ddlActive = data.ddl_active;
    updateDdlButtonUI();
  }

  if (data.active_preset !== undefined) {
    state.settings.active_preset = data.active_preset;
    updatePresetButtonsUI();
  }
}

// ------------------------------------------------------------------
// Mini Media Player
// ------------------------------------------------------------------
window.mediaPlayerIsPlaying = false;
let windowsMediaActive = false;
let lastWindowsMediaB64 = "";
let currentMediaDuration = 0;
let currentMediaTitle = "";
let mediaTrackStartTime = Date.now();
let mediaElapsedOffset = 0;

function initMediaPlayer() {
  const playBtn = document.getElementById("player-play-btn");
  const prevBtn = document.getElementById("player-prev-btn");
  const nextBtn = document.getElementById("player-next-btn");
  const progressContainer = document.getElementById("player-progress-container");

  if (playBtn) playBtn.addEventListener("click", togglePlay);
  if (prevBtn) prevBtn.addEventListener("click", playPrev);
  if (nextBtn) nextBtn.addEventListener("click", playNext);

  if (progressContainer) {
    progressContainer.addEventListener("click", (e) => {
      if (currentMediaDuration > 0 && windowsMediaActive) {
        const rect = progressContainer.getBoundingClientRect();
        const clickX = e.clientX - rect.left;
        const ratio = Math.max(0, Math.min(1, clickX / rect.width));
        const seekSeconds = ratio * currentMediaDuration;
        if (!sendWsMessage({ type: "media_control", action: "seek", position: seekSeconds })) {
          apiPost("/api/media/control", { action: "seek", position: seekSeconds });
        }
      }
    });
  }

  resetPlayerUI();
  setInterval(pollWindowsMedia, 800);
}

function togglePlay() {
  if (windowsMediaActive) {
    if (!sendWsMessage({ type: "media_control", action: "play_pause" })) {
      apiPost("/api/media/control", { action: "play_pause" });
    }
  }
}

function playPrev() {
  if (windowsMediaActive) {
    if (!sendWsMessage({ type: "media_control", action: "previous" })) {
      apiPost("/api/media/control", { action: "previous" });
    }
  }
}

function playNext() {
  if (windowsMediaActive) {
    if (!sendWsMessage({ type: "media_control", action: "next" })) {
      apiPost("/api/media/control", { action: "next" });
    }
  }
}

function resetPlayerUI() {
  const titleEl = document.getElementById("player-title");
  const artistEl = document.getElementById("player-artist");
  const badgeEl = document.getElementById("player-badge");
  const playIcon = document.getElementById("player-play-icon");
  const record = document.getElementById("player-record");
  const progressBar = document.getElementById("player-progress");
  const currentTimeEl = document.getElementById("player-current-time");
  const durationTimeEl = document.getElementById("player-duration");
  const artImg = document.getElementById("player-art-img");

  if (titleEl) titleEl.innerText = "No Active Media";
  if (artistEl) artistEl.innerText = "Play audio on Windows (e.g. YouTube, Spotify)";

  if (badgeEl) {
    badgeEl.innerText = "IDLE";
    badgeEl.className = "text-[7px] font-mono text-zinc-500 bg-zinc-500/10 px-1 py-0.2 rounded border border-zinc-500/20 font-bold flex-shrink-0";
  }

  if (playIcon) playIcon.className = "fa-solid fa-play text-xs ml-0.5";
  if (record) record.classList.add("paused-animation");
  const eq = document.getElementById("player-eq-container");
  if (eq) eq.classList.add("paused-eq");
  if (progressBar) progressBar.style.width = "0%";
  if (currentTimeEl) currentTimeEl.innerText = "0:00";
  if (durationTimeEl) durationTimeEl.innerText = "0:00";
  if (artImg) {
    artImg.classList.add("hidden");
    artImg.src = "";
  }

  window.mediaPlayerIsPlaying = false;
  lastWindowsMediaB64 = "";
  currentMediaDuration = 0;
  currentMediaTitle = "";
}

export function applyMediaStatus(data) {
  if (!data) return;

  if (data.status === "success") {
    windowsMediaActive = true;

    const titleEl = document.getElementById("player-title");
    const artistEl = document.getElementById("player-artist");
    const badgeEl = document.getElementById("player-badge");

    const trackTitle = data.title || "Unknown Title";
    if (titleEl) titleEl.innerText = trackTitle;
    
    // Track title change to reset local timeline timer and announce on stage screen
    if (trackTitle !== currentMediaTitle) {
      currentMediaTitle = trackTitle;
      mediaTrackStartTime = Date.now();
      mediaElapsedOffset = data.position || 0;
      if (trackTitle && trackTitle !== "Unknown Title") {
        announceStageSong(trackTitle);
      }
    }

    if (artistEl) {
      artistEl.innerText = data.artist || "Streaming Audio";
    }

    if (badgeEl) {
      badgeEl.innerText = "SYSTEM";
      badgeEl.className = "text-[7px] font-mono text-amber-500 bg-amber-500/10 px-1 py-0.2 rounded border border-amber-500/20 font-bold flex-shrink-0";
    }

    const isPlaying = data.playback_status === 4;
    window.mediaPlayerIsPlaying = isPlaying;

    const playIcon = document.getElementById("player-play-icon");
    if (playIcon) {
      if (isPlaying) {
        playIcon.className = "fa-solid fa-pause text-xs";
      } else {
        playIcon.className = "fa-solid fa-play text-xs ml-0.5";
      }
    }

    const record = document.getElementById("player-record");
    if (record) {
      if (isPlaying) {
        record.classList.remove("paused-animation");
      } else {
        record.classList.add("paused-animation");
      }
    }

    const eq = document.getElementById("player-eq-container");
    if (eq) {
      if (isPlaying) {
        eq.classList.remove("paused-eq");
      } else {
        eq.classList.add("paused-eq");
      }
    }

    const progressBar = document.getElementById("player-progress");
    const currentTimeEl = document.getElementById("player-current-time");
    const durationTimeEl = document.getElementById("player-duration");

    const dur = data.duration || 0;
    currentMediaDuration = dur;

    const formatTime = (seconds) => {
      const m = Math.floor(seconds / 60);
      const s = Math.floor(seconds % 60).toString().padStart(2, "0");
      return `${m}:${s}`;
    };

    if (dur > 0) {
      const pos = data.position || 0;
      const percent = (pos / dur) * 100;
      if (progressBar) progressBar.style.width = Math.min(100, Math.max(0, percent)) + "%";
      if (currentTimeEl) currentTimeEl.innerText = formatTime(pos);
      if (durationTimeEl) durationTimeEl.innerText = formatTime(dur);
    } else {
      // For streaming without explicit duration (e.g. YouTube/Browser tabs)
      if (isPlaying) {
        const elapsed = Math.floor((Date.now() - mediaTrackStartTime) / 1000) + mediaElapsedOffset;
        if (currentTimeEl) currentTimeEl.innerText = formatTime(elapsed);
        if (durationTimeEl) durationTimeEl.innerText = "LIVE";
        if (progressBar) progressBar.style.width = "100%";
      } else {
        if (currentTimeEl) currentTimeEl.innerText = "PAUSED";
        if (durationTimeEl) durationTimeEl.innerText = "LIVE";
        if (progressBar) progressBar.style.width = "0%";
      }
    }

    const artImg = document.getElementById("player-art-img");
    if (artImg) {
      if (data.thumbnail) {
        if (data.thumbnail !== lastWindowsMediaB64) {
          lastWindowsMediaB64 = data.thumbnail;
          artImg.src = data.thumbnail.startsWith("data:") ? data.thumbnail : ("data:image/jpeg;base64," + data.thumbnail);
        }
        artImg.classList.remove("hidden");
      } else {
        artImg.classList.add("hidden");
        artImg.src = "";
        lastWindowsMediaB64 = "";
      }
    }

    if (avrState.power && (avrState.source === "BLUETOOTH" || avrState.source === "OPTICAL")) {
      updateAVRConsoleUI();
    }

  } else {
    if (windowsMediaActive) {
      resetPlayerUI();
    }
  }
}

async function pollWindowsMedia() {
  // If WebSocket is actively connected, skip redundant HTTP requests
  if (isWsConnected()) return;

  try {
    const data = await apiGet("/api/media/status");
    applyMediaStatus(data);
  } catch (err) {
    console.error("Error polling Windows media status:", err);
  }
}

// ------------------------------------------------------------------
// Speakers Cone Vibrating & Neon Glow Animations Loop
// ------------------------------------------------------------------
let pulseAngle = 0;
let peakHistory = [];
const historyLen = 12;
let currentBassGlow = 0.0;
const bassEnvelope = new BassEnvelope();

// Smart Stream Topology Auto-Detection (Stereo 2.1 vs 5.1 Surround vs 5.1 Standby)
let currentStreamMode = "standby"; // "standby" | "stereo" | "surround"
let lastSurroundActiveTime = 0;
let lastFrontActiveTime = 0;

// Stage Backdrop Screen / HUD Marquee (Left-to-Right Letter Intro Cascade + ~3s Hold + Outro Dissolve)
let currentWatermarkText = "";
let currentWatermarkClass = "";
let stageMarqueeTimer = null;
let marqueeIndex = 0;
let lastAnnouncedSong = "";

export function cleanSongTitle(title) {
  if (!title || title === "Unknown Title") return "";
  let clean = title
    .replace(/\s*[\(\[\{](official\s*)?(music\s*)?(video|audio|lyrics|hd|4k|remastered|explicit|clean|visualizer)[\)\]\}]/gi, "")
    .replace(/\s*-\s*topic$/gi, "")
    .replace(/\s*-\s*lyrics$/gi, "")
    .replace(/\s*\|\s*.*$/gi, "")
    .trim();
  if (clean.length > 36) {
    clean = clean.slice(0, 34).trim() + "..";
  }
  return clean.toUpperCase();
}

export function setStageWatermark(modeText, modeClass, force = false, isScroll = false) {
  const watermark = document.getElementById("stage-watermark-text");
  if (!watermark) return;

  if (!force && currentWatermarkText === modeText && currentWatermarkClass === modeClass) {
    return;
  }

  currentWatermarkText = modeText;
  currentWatermarkClass = modeClass;

  // Clear existing characters and reset animation classes cleanly
  watermark.classList.remove("wm-animating", "dvd-scroll");
  void watermark.offsetWidth; // Force CSS reflow to cleanly restart keyframe animations

  // Detect complex scripts (Sinhala, Tamil, Devanagari, Arabic) so text shaping
  // (vowel signs, virama, ZWJ conjuncts like යංශය/රකාරාංශය) is never broken by per-char spans.
  const hasComplexScript = /[\u0D80-\u0DFF\u0B80-\u0BFF\u0900-\u097F\u0600-\u06FF]/.test(modeText);

  // Split into grapheme clusters when supported so combining marks stay attached
  const splitGraphemes = (text) => {
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
      return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment);
    }
    return Array.from(text);
  };

  const chars = splitGraphemes(modeText);
  const totalChars = chars.length;

  // Consistent typography locked to exact Image 2 proportion (never overflows on maximized screens)
  const fontClasses = "text-6xl sm:text-7xl md:text-[92px]";
  const trackingClass = hasComplexScript ? "tracking-normal is-complex-script" : "tracking-[0.12em]";

  const isDvdScrollMode = isScroll || modeClass === "mode-song";

  if (isDvdScrollMode) {
    // DVD Player Style Horizontal Marquee Scroll — render full text node so complex scripts shape cleanly
    const scrollDuration = Math.min(14.0, Math.max(9.5, totalChars * 0.45));
    watermark.style.setProperty("--scroll-duration", `${scrollDuration}s`);
    watermark.className = `stage-watermark-stroke ${modeClass} dvd-scroll ${fontClasses} font-black ${trackingClass} uppercase leading-none inline-flex items-center justify-center`;
    watermark.textContent = modeText;

    // Schedule next marquee rotation after DVD scroll finishes + 5.5s clean soundstage rest
    scheduleNextStageScreen(Math.round((scrollDuration + 5.5) * 1000));

  } else {
    // Standard Cinematic Sequence (Intro Cascade + ~3s Hold + Slow Outro Dissolve Wave)
    watermark.className = `stage-watermark-stroke ${modeClass} wm-animating ${fontClasses} font-black ${trackingClass} uppercase leading-none inline-flex items-center justify-center`;
    watermark.innerHTML = "";

    if (hasComplexScript) {
      const span = document.createElement("span");
      span.className = "wm-char";
      span.textContent = modeText;
      span.style.setProperty("--char-index", 0);
      span.style.setProperty("--total-chars", 1);
      watermark.appendChild(span);
    } else {
      chars.forEach((char, idx) => {
        const span = document.createElement("span");
        span.className = "wm-char" + (char === " " ? " wm-space" : "");
        if (char === " ") {
          span.innerHTML = "&nbsp;";
        } else {
          span.textContent = char;
        }
        span.style.setProperty("--char-index", idx);
        span.style.setProperty("--total-chars", totalChars);
        watermark.appendChild(span);
      });
    }

    // Schedule next marquee rotation after 4.6s animation + 0.6s pause (~5.2s)
    scheduleNextStageScreen(5200);
  }
}

window.setStageWatermark = setStageWatermark;

export function scheduleNextStageScreen(delayMs) {
  if (stageMarqueeTimer) {
    clearTimeout(stageMarqueeTimer);
  }
  stageMarqueeTimer = setTimeout(() => {
    rotateStageScreen(1);
  }, delayMs);
}

window.scheduleNextStageScreen = scheduleNextStageScreen;

let lastRandomItemText = "";

export function isAnyMediaActive() {
  return (
    (windowsMediaActive && window.mediaPlayerIsPlaying) ||
    currentStreamMode === "surround" ||
    currentStreamMode === "stereo" ||
    (typeof state.windowsAudioPeak === "number" && state.windowsAudioPeak > 0.008)
  );
}

window.isAnyMediaActive = isAnyMediaActive;

export function getStageScreenItems() {
  const isPlaying = isAnyMediaActive();

  // If NOT playing anything: Keep solid Standby status (do not rotate randomly)
  if (!isPlaying) {
    let modeText = "5.1 STANDBY";
    let modeClass = "mode-standby";
    if (state.eightd && state.eightd.active) {
      modeText = state.eightd.mode === "16d" ? "16D DUAL VORTEX" : "8D SPATIAL";
      modeClass = state.eightd.mode === "16d" ? "mode-16d" : "mode-8d";
    } else if (state.channelCount <= 2) {
      modeText = "STEREO 2.0";
      modeClass = "mode-stereo";
    }
    return [{ text: modeText, class: modeClass }];
  }

  // When media IS playing: dynamically rotate through random items!
  const pool = [];

  // 1. Brand name separately (e.g. SAMSUNG)
  const recBrand = (state.settings && state.settings.receiver_brand ? state.settings.receiver_brand.trim() : "") ||
    localStorage.getItem("receiver_brand") || "SAMSUNG";
  if (recBrand) {
    pool.push({ text: recBrand.toUpperCase(), class: "mode-brand" });
  }

  // 2. Model name separately (e.g. HT-F453RK/XL)
  const recModel = (state.settings && state.settings.receiver_model ? state.settings.receiver_model.trim() : "") ||
    localStorage.getItem("receiver_model") || "HT-F453RK/XL";
  if (recModel) {
    pool.push({ text: recModel.toUpperCase(), class: "mode-model" });
  }

  // 3. RMS power formatted as "1000W RMS" (dana illakamata eha paththen W kiyala watila RMS watunanam athi, kamawa nathuwa)
  const rmsWatts = Number(state.settings && state.settings.receiver_watts ? state.settings.receiver_watts :
    localStorage.getItem("receiver_watts")) || 1000;
  pool.push({ text: `${rmsWatts}W RMS`, class: "mode-watts" });

  // 4. Dolby Digital or Active Mode (dolby digital on karalanam thiyenne "DOLBY DIGITAL" kiyalai)
  if (state.ddlActive) {
    pool.push({ text: "DOLBY DIGITAL", class: "mode-surround" });
  } else if (currentStreamMode === "surround") {
    pool.push({ text: "5.1 SURROUND", class: "mode-surround" });
  } else if (currentStreamMode === "stereo") {
    pool.push({ text: "2.1 STEREO", class: "mode-stereo" });
  }

  // 5. Playing Song Title (DVD Player scroll if long)
  const songTitle = cleanSongTitle(currentMediaTitle);
  if (windowsMediaActive && songTitle) {
    pool.push({ text: `♫ ${songTitle}`, class: "mode-song", isScroll: true });
  }

  return pool;
}

export function rotateStageScreen(step = 1) {
  const isPlaying = isAnyMediaActive();
  const items = getStageScreenItems();
  if (!items || items.length === 0) return;

  if (!isPlaying) {
    // In idle / standby: show standby
    const standbyItem = items[0];
    setStageWatermark(standbyItem.text, standbyItem.class, false);
    return;
  }

  // When media is playing: Pick randomly from the pool without repeating the exact same item
  let candidate = items[0];
  if (items.length > 1) {
    const candidates = items.filter(it => it.text !== lastRandomItemText);
    const chosenList = candidates.length > 0 ? candidates : items;
    const randomIdx = Math.floor(Math.random() * chosenList.length);
    candidate = chosenList[randomIdx];
  }

  lastRandomItemText = candidate.text;
  setStageWatermark(candidate.text, candidate.class, true, !!candidate.isScroll);
}

window.rotateStageScreen = rotateStageScreen;

export function restartStageMarqueeTimer() {
  if (stageMarqueeTimer) {
    clearTimeout(stageMarqueeTimer);
  }
  stageMarqueeTimer = setTimeout(() => {
    rotateStageScreen(1);
  }, 5200);
}

window.restartStageMarqueeTimer = restartStageMarqueeTimer;

export function announceStageSong(rawTitle) {
  const songTitle = cleanSongTitle(rawTitle);
  if (!songTitle) return;
  lastAnnouncedSong = rawTitle;
  setStageWatermark(`♫ ${songTitle}`, "mode-song", true, true);
}

window.announceStageSong = announceStageSong;

export function updateStreamTopologyUI(mode) {
  if (mode === true) mode = "stereo";
  if (mode === false) mode = "surround";
  currentStreamMode = mode || "standby";
  state.isStereoStream = (currentStreamMode === "stereo");

  // Only dim surround speakers if actively verified as Stereo 2.1 playback
  const isDimmed = (currentStreamMode === "stereo") && !state.solo.active;
  const surroundIds = ["center", "surroundL", "surroundR"];

  surroundIds.forEach(id => {
    const wrapper = document.getElementById("speaker-wrapper-" + id);
    const card = document.getElementById("card-" + id);
    if (wrapper) {
      if (isDimmed) {
        wrapper.classList.add("speaker-stream-dimmed");
      } else {
        wrapper.classList.remove("speaker-stream-dimmed");
      }
    }
    if (card) {
      if (isDimmed) {
        card.classList.add("card-stream-dimmed");
      } else {
        card.classList.remove("card-stream-dimmed");
      }
    }
  });

  // Ensure active front stereo pair (L, R) and subwoofer are never dimmed
  ["towerL", "towerR", "subwoofer"].forEach(id => {
    const wrapper = document.getElementById("speaker-wrapper-" + id);
    const card = document.getElementById("card-" + id);
    if (wrapper && !state.solo.active) {
      wrapper.classList.remove("speaker-stream-dimmed");
    }
    if (card) {
      card.classList.remove("card-stream-dimmed");
    }
  });

  // Update stage backdrop watermark & live stream badge
  const badge = document.getElementById("badge-stream-mode");

  let modeText = "5.1 STANDBY";
  let modeClass = "mode-standby";

  if (state.eightd && state.eightd.active) {
    if (state.eightd.mode === "16d") {
      modeText = "16D DUAL VORTEX";
      modeClass = "mode-16d";
    } else {
      modeText = "8D SPATIAL";
      modeClass = "mode-8d";
    }
  } else if (state.channelCount <= 2) {
    modeText = "STEREO 2.0";
    modeClass = "mode-stereo";
  } else if (currentStreamMode === "stereo") {
    modeText = "2.1 STEREO";
    modeClass = "mode-stereo";
  } else if (currentStreamMode === "surround") {
    modeText = "5.1 SURROUND";
    modeClass = "mode-surround";
  } else {
    modeText = "5.1 STANDBY";
    modeClass = "mode-standby";
  }

  setStageWatermark(modeText, modeClass);
  marqueeIndex = 0;
  restartStageMarqueeTimer();

  if (badge) {
    if (state.channelCount <= 2) {
      badge.innerText = "STEREO 2.0";
      badge.className = "hidden px-2 py-0.5 rounded-full text-[8px] font-mono font-bold tracking-wider uppercase border transition-all duration-300 bg-zinc-800/80 text-zinc-400 border-zinc-700 cursor-default";
      badge.title = "Hardware Output: Stereo 2.0 (Headphones/Laptop Speakers)";
    } else if (currentStreamMode === "stereo") {
      badge.innerText = "2.1 STEREO STREAM";
      badge.className = "hidden px-2 py-0.5 rounded-full text-[8px] font-mono font-bold tracking-wider uppercase border transition-all duration-300 bg-cyan-500/10 text-cyan-400 border-cyan-500/30 cursor-default";
      badge.title = "Smart Auto-Detection: Stereo 2.1 audio stream detected. Center and Surround speakers dimmed.";
    } else if (currentStreamMode === "surround") {
      badge.innerText = "5.1 SURROUND ACTIVE";
      badge.className = "hidden px-2 py-0.5 rounded-full text-[8px] font-mono font-bold tracking-wider uppercase border transition-all duration-300 bg-amber-500/10 text-amber-400 border-amber-500/30 cursor-default";
      badge.title = "Smart Auto-Detection: 5.1 Multi-channel audio stream active across all speakers.";
    } else {
      // Standby / Ready state: All 6 speakers clean and ready
      badge.innerText = "5.1 STANDBY";
      badge.className = "hidden px-2 py-0.5 rounded-full text-[8px] font-mono font-bold tracking-wider uppercase border transition-all duration-300 bg-zinc-800/80 text-zinc-300 border-zinc-700/60 cursor-default";
      badge.title = "Home Theater 5.1 Ready: System on standby with all 6 channels ready.";
    }
  }
}
window.updateStreamTopologyUI = updateStreamTopologyUI;

let _lastSleepState = null;
let _speakerDomCache = null;
let _speakerRafId = null;
let _wasMutedReset = false;

function _getSpeakerDomCache() {
  if (_speakerDomCache) return _speakerDomCache;
  const cache = {
    neonRing: document.getElementById("subwoofer-neon-ring"),
    airRipple1: document.getElementById("air-ripple-1"),
    airRipple2: document.getElementById("air-ripple-2"),
    channels: {}
  };
  ids.forEach(id => {
    cache.channels[id] = {
      speaker: document.getElementById('speaker-wrapper-' + id),
      cone: document.getElementById('cone-' + id),
      glowLight: document.getElementById('glow-light-' + id)
    };
  });
  _speakerDomCache = cache;
  return cache;
}

// Sleep indicators sit beside the cabinet so dimming never hides the letters.
function updateSpeakerSleepUI() {
  const sleeping = state.channelCount > 2 && currentStreamMode === "stereo"
    && !state.solo.active && !state.startupAnimating && !state.isSystemMuted;
  if (sleeping === _lastSleepState) return;
  _lastSleepState = sleeping;
  for (const id of ["center", "surroundL", "surroundR"]) {
    const card = document.getElementById(`card-${id}`);
    const wrapper = document.getElementById(`speaker-wrapper-${id}`);
    if (!card || !wrapper) continue;
    let indicator = document.getElementById(`sleep-${id}`);
    if (!indicator) {
      indicator = document.createElement("span");
      indicator.id = `sleep-${id}`;
      indicator.className = "speaker-sleep-indicator";
      indicator.setAttribute("aria-hidden", "true");
      indicator.innerHTML = "<span>z</span><span>z</span><span>Z</span>";
      card.appendChild(indicator);
    }
    const visible = sleeping && !card.classList.contains("hidden");
    indicator.classList.toggle("is-sleeping", visible);
    if (visible) indicator.style.top = `${wrapper.offsetTop + 8}px`;
  }
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && _speakerRafId === null) {
    _speakerRafId = requestAnimationFrame(animateSpeakerPulses);
  }
});

function animateSpeakerPulses(now = performance.now()) {
  if (document.hidden) {
    _speakerRafId = null;
    return;
  }
  updateSpeakerSleepUI();
  const dom = _getSpeakerDomCache();
  const measuredBass = bassEnvelope.update(state.bass, now, state.isSystemMuted);
  currentBassGlow = measuredBass.level;
  if (!state.isSystemMuted) {
    _wasMutedReset = false;
    pulseAngle += 0.10;

    const peak = state.windowsAudioPeak;

    const isMultiChannel = (state.channelCount || 6) > 2;

    // --- Smart Auto-Detection: Track Front vs Surround Activity ---
    if (isMultiChannel) {
      const frontEnergy = Math.max(state.channelPeaks["towerL"] || 0.0, state.channelPeaks["towerR"] || 0.0);
      const surroundEnergy = Math.max(
        state.channelPeaks["center"] || 0.0,
        state.channelPeaks["surroundL"] || 0.0,
        state.channelPeaks["surroundR"] || 0.0
      );

      const nowMs = Date.now();
      const isAudioActive = (frontEnergy > 0.012 || peak > 0.02 || window.mediaPlayerIsPlaying);
      if (isAudioActive) {
        lastFrontActiveTime = nowMs;
      }
      if (surroundEnergy > 0.007) {
        lastSurroundActiveTime = nowMs;
      }

      // If audio is actively playing:
      if (nowMs - lastFrontActiveTime < 1600) {
        if (nowMs - lastSurroundActiveTime > 650) {
          // Playing in Stereo 2.1: Dim center & surrounds
          if (currentStreamMode !== "stereo") {
            updateStreamTopologyUI("stereo");
          }
        } else {
          // Playing in 5.1 Surround: All 6 channels active
          if (currentStreamMode !== "surround") {
            updateStreamTopologyUI("surround");
          }
        }
      } else {
        // IDLE / SILENT: Home Theater is on 5.1 Standby! Keep all 6 speakers visible & beautiful!
        if (currentStreamMode !== "standby") {
          updateStreamTopologyUI("standby");
        }
      }
    }

    const { neonRing, airRipple1, airRipple2 } = dom;

    if (neonRing) {
      neonRing.setAttribute("stroke-width", (currentBassGlow * 4.2).toFixed(1));
      neonRing.setAttribute("opacity", (currentBassGlow * 0.98).toFixed(2));
    }

    if (airRipple1) {
      airRipple1.setAttribute("opacity", (measuredBass.kick * 0.92).toFixed(2));
      airRipple1.setAttribute("transform", `translate(0, ${measuredBass.kick * 10})`);
    }

    if (airRipple2) {
      airRipple2.setAttribute("opacity", (measuredBass.kick * 0.75).toFixed(2));
      airRipple2.setAttribute("transform", `translate(0, ${measuredBass.kick * 18})`);
    }

    ids.forEach(id => {
      const isSurroundChannel = (id === "center" || id === "surroundL" || id === "surroundR");
      const isDimmed = isMultiChannel && (currentStreamMode === "stereo") && isSurroundChannel && !state.solo.active;

      const vol = state.volumes[id] / 100;
      const rawChPeak = state.channelPeaks[id] || 0.0;
      
      // Dimmed surround channels remain stationary at 0 pulse
      let chPeak = 0.0;
      if (!isDimmed) {
        chPeak = isMultiChannel ? rawChPeak : Math.max(rawChPeak, (peak > 0.03 ? peak * 0.35 : 0.0));
      }
      if (id === 'subwoofer') chPeak = currentBassGlow;

      const { speaker, cone, glowLight } = dom.channels[id];
      if (speaker) {
        if (isDimmed) {
          speaker.style.transform = "scale(0.98)";
        } else {
          let multiplier = 0.05;
          let pulseValue = chPeak;
          if (id === "subwoofer") {
            multiplier = 0.012;
            pulseValue = currentBassGlow;
          } else if (id === "surroundL" || id === "surroundR") {
            multiplier = 0.04;
          }

          const scale = 1 + (pulseValue * vol * multiplier);
          if (id === "subwoofer") {
            // Oscillation is decorative motion driven only by measured bass energy.
            const strength = currentBassGlow > 0.008 ? currentBassGlow * vol : 0;
            const x = Math.sin(now * 0.075) * strength * 1.4;
            const y = Math.sin(now * 0.093) * strength * 0.65;
            const tilt = Math.sin(now * 0.061) * strength * 0.35;
            speaker.style.transform = `translate(${x.toFixed(3)}px, ${y.toFixed(3)}px) rotate(${tilt.toFixed(3)}deg) scale(${scale.toFixed(4)})`;
          } else {
            speaker.style.transform = "scale(" + scale.toFixed(4) + ")";
          }
        }
      }

      if (cone) {
        if (isDimmed) {
          cone.style.transform = "scale(1)";
        } else {
          const driverVib = (id === "subwoofer") ? currentBassGlow : chPeak;
          const vibration = 1.0 + (vol * (id === 'subwoofer' ? 0.10 : 0.16) * driverVib);
          cone.style.transform = `scale(${vibration.toFixed(3)})`;
        }
      }

      if (glowLight) {
        if (isDimmed || vol === 0 || chPeak < 0.008) {
          glowLight.style.opacity = (isDimmed || id === 'subwoofer') ? '0' : '0.05';
          glowLight.style.transform = 'scale(0.85)';
        } else {
          const glowOpacity = Math.min(1.0, (vol * 0.3) + (chPeak * 0.7 * vol));
          const glowScale = 0.85 + (vol * 0.3) + (chPeak * 0.2);
          glowLight.style.opacity = glowOpacity.toFixed(2);
          glowLight.style.transform = `scale(${glowScale.toFixed(2)})`;
        }
      }
    });

    if (state.channelCount <= 2 && state.maudioDualMode) {
      updateDualRigPulses(now, measuredBass, peak);
    }
  } else if (!_wasMutedReset) {
    _wasMutedReset = true;
    currentBassGlow = 0.0;
    const { neonRing, airRipple1, airRipple2 } = dom;
    if (neonRing) {
      neonRing.setAttribute("stroke-width", "0");
      neonRing.setAttribute("opacity", "0");
    }
    if (airRipple1) {
      airRipple1.setAttribute("opacity", "0");
      airRipple1.setAttribute("transform", "translate(0, 0)");
    }
    if (airRipple2) {
      airRipple2.setAttribute("opacity", "0");
      airRipple2.setAttribute("transform", "translate(0, 0)");
    }

    ids.forEach(id => {
      const isDimmed = (currentStreamMode === "stereo") && (id === "center" || id === "surroundL" || id === "surroundR") && !state.solo.active;
      const { speaker, cone, glowLight } = dom.channels[id];
      if (speaker) speaker.style.transform = isDimmed ? "scale(0.98)" : "scale(1)";
      if (cone) cone.style.transform = '';
      if (glowLight) {
        glowLight.style.opacity = '0';
        glowLight.style.transform = 'scale(0.8)';
      }
    });

    if (state.channelCount <= 2 && state.maudioDualMode) {
      resetDualRigPulses();
    }
  }
  _speakerRafId = requestAnimationFrame(animateSpeakerPulses);
}

function updateDualRigPulses(now, measuredBass, peak) {
  const volL = (state.volumes["towerL"] ?? 80) / 100;
  const volR = (state.volumes["towerR"] ?? 80) / 100;
  const peakL = Math.max(state.channelPeaks["towerL"] || 0.0, peak > 0.03 ? peak * 0.35 : 0.0);
  const peakR = Math.max(state.channelPeaks["towerR"] || 0.0, peak > 0.03 ? peak * 0.35 : 0.0);

  const vfdTop = document.getElementById("dual-vfd-top");
  const vfdBot = document.getElementById("dual-vfd-bot");
  if (vfdTop) vfdTop.textContent = (state.isSystemMuted || volL === 0) ? "MUTE" : "AUX 1";
  if (vfdBot) vfdBot.textContent = (state.isSystemMuted || volR === 0) ? "MUTE" : "AUX 2";

  const towers = [
    { key: "towerL1", vol: volL, chPeak: peakL },
    { key: "towerL2", vol: volL, chPeak: peakL },
    { key: "towerR1", vol: volR, chPeak: peakR },
    { key: "towerR2", vol: volR, chPeak: peakR }
  ];

  towers.forEach(({ key, vol, chPeak }) => {
    const wrapper = document.getElementById(`dual-wrapper-${key}`);
    if (wrapper) wrapper.style.transform = `scale(${(1 + chPeak * vol * 0.05).toFixed(4)})`;
    const cone = document.getElementById(`dual-cone-${key}`);
    if (cone) cone.style.transform = `scale(${(1 + vol * 0.16 * chPeak).toFixed(3)})`;
    const glow = document.getElementById(`dual-glow-${key}`);
    if (glow) {
      if (vol === 0 || chPeak < 0.008) {
        glow.style.opacity = "0.05";
        glow.style.transform = "scale(0.85)";
      } else {
        glow.style.opacity = Math.min(1.0, vol * 0.3 + chPeak * 0.7 * vol).toFixed(2);
        glow.style.transform = `scale(${(0.85 + vol * 0.3 + chPeak * 0.2).toFixed(2)})`;
      }
    }
  });

  const subs = [
    { side: "L", vol: volL },
    { side: "R", vol: volR }
  ];

  subs.forEach(({ side, vol }) => {
    const bassEff = currentBassGlow * vol;
    const wrapper = document.getElementById(`dual-wrapper-sub${side}`);
    if (wrapper) {
      const scale = 1 + bassEff * 0.012;
      const strength = currentBassGlow > 0.008 ? bassEff : 0;
      const x = Math.sin(now * 0.075) * strength * 1.4;
      const y = Math.sin(now * 0.093) * strength * 0.65;
      const tilt = Math.sin(now * 0.061) * strength * 0.35;
      wrapper.style.transform = `translate(${x.toFixed(3)}px, ${y.toFixed(3)}px) rotate(${tilt.toFixed(3)}deg) scale(${scale.toFixed(4)})`;
    }
    const cone = document.getElementById(`dual-cone-sub${side}`);
    if (cone) cone.style.transform = `scale(${(1 + vol * 0.10 * currentBassGlow).toFixed(3)})`;
    const neon = document.getElementById(`dual-sub-neon-${side}`);
    if (neon) {
      neon.setAttribute("stroke-width", (bassEff * 4.2).toFixed(1));
      neon.setAttribute("opacity", (bassEff * 0.98).toFixed(2));
    }
    const r1 = document.getElementById(`dual-ripple-${side}1`);
    const r2 = document.getElementById(`dual-ripple-${side}2`);
    if (r1) {
      r1.setAttribute("opacity", (measuredBass.kick * vol * 0.92).toFixed(2));
      r1.setAttribute("transform", `translate(0, ${(measuredBass.kick * vol * 10).toFixed(2)})`);
    }
    if (r2) {
      r2.setAttribute("opacity", (measuredBass.kick * vol * 0.75).toFixed(2));
      r2.setAttribute("transform", `translate(0, ${(measuredBass.kick * vol * 18).toFixed(2)})`);
    }
  });
}

function resetDualRigPulses() {
  const vfdTop = document.getElementById("dual-vfd-top");
  const vfdBot = document.getElementById("dual-vfd-bot");
  if (vfdTop) vfdTop.textContent = "MUTE";
  if (vfdBot) vfdBot.textContent = "MUTE";

  ["towerL1", "towerL2", "towerR1", "towerR2", "subL", "subR"].forEach(key => {
    const wrapper = document.getElementById(`dual-wrapper-${key}`);
    if (wrapper) wrapper.style.transform = "scale(1)";
    const cone = document.getElementById(`dual-cone-${key}`);
    if (cone) cone.style.transform = "";
    const glow = document.getElementById(`dual-glow-${key}`);
    if (glow) {
      glow.style.opacity = "0";
      glow.style.transform = "scale(0.8)";
    }
  });

  ["L", "R"].forEach(side => {
    const neon = document.getElementById(`dual-sub-neon-${side}`);
    if (neon) {
      neon.setAttribute("stroke-width", "0");
      neon.setAttribute("opacity", "0");
    }
    ["1", "2"].forEach(n => {
      const ripple = document.getElementById(`dual-ripple-${side}${n}`);
      if (ripple) {
        ripple.setAttribute("opacity", "0");
        ripple.setAttribute("transform", "translate(0, 0)");
      }
    });
  });
}

// Speaker click-and-hold glow handlers
function initSpeakerGlowHandlers() {
  ids.forEach(id => {
    const wrapper = document.getElementById(`speaker-wrapper-${id}`);
    if (wrapper) {
      const addGlow = () => {
        wrapper.classList.add("speaker-clicked-glow");
      };

      const removeGlow = () => {
        wrapper.classList.remove("speaker-clicked-glow");
      };

      wrapper.addEventListener("mousedown", addGlow);
      wrapper.addEventListener("touchstart", addGlow, { passive: true });

      wrapper.addEventListener("mouseup", removeGlow);
      wrapper.addEventListener("mouseleave", removeGlow);
      wrapper.addEventListener("touchend", removeGlow);
      wrapper.addEventListener("touchcancel", removeGlow);
    }
  });
}

function setToggleUI(btnId, knobId, active) {
  const btn = document.getElementById(btnId);
  const knob = document.getElementById(knobId);
  if (!btn || !knob) return;
  btn.dataset.active = active ? "true" : "false";
  if (active) {
    btn.className = "w-12 h-6 rounded-full bg-amber-500 relative transition-all flex-shrink-0";
    knob.className = "absolute top-0.5 left-6 w-5 h-5 rounded-full bg-black transition-all";
  } else {
    btn.className = "w-12 h-6 rounded-full bg-zinc-800 border border-zinc-700 relative transition-all flex-shrink-0";
    knob.className = "absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-zinc-400 transition-all";
  }
}

async function initAppSettings() {
  const data = await apiGet("/api/settings");
  if (data && data.status === "success") {
    state.settings = data.settings || state.settings;
    state.startupEnabled = !!data.startup_enabled;

    setToggleUI("toggle-startup", "toggle-startup-knob", state.startupEnabled);
    setToggleUI("toggle-notifications", "toggle-notifications-knob", state.settings.notifications_enabled !== false);
    setToggleUI("toggle-minimize-tray", "toggle-minimize-tray-knob", state.settings.minimize_to_tray_on_close !== false);

    if (state.settings.crossover_hz) {
      const crossoverSelect = document.getElementById("set-crossover");
      const crossoverDisplay = document.getElementById("infoCrossoverVal");
      if (crossoverSelect) crossoverSelect.value = String(state.settings.crossover_hz);
      if (crossoverDisplay) crossoverDisplay.innerText = `${state.settings.crossover_hz} Hz`;
    }

    applyCalibrationUI();
    if (state.settings.active_profile) {
      highlightPreset(state.settings.active_profile);
    }
  }

  const startupBtn = document.getElementById("toggle-startup");
  if (startupBtn) {
    startupBtn.addEventListener("click", async () => {
      const newState = startupBtn.dataset.active !== "true";
      const res = await apiPost("/api/startup/toggle", { enabled: newState });
      if (res && res.status === "success") {
        state.startupEnabled = res.enabled;
        setToggleUI("toggle-startup", "toggle-startup-knob", res.enabled);
        showToast("Startup Setting Updated",
          res.enabled ? "App will launch automatically with Windows." : "App will no longer launch automatically.",
          "brand-blue");
      } else {
        showToast("Startup Update Failed", "Could not update the Windows startup registration.", "brand-amber");
      }
    });
  }

  const notifBtn = document.getElementById("toggle-notifications");
  if (notifBtn) {
    notifBtn.addEventListener("click", async () => {
      const newState = notifBtn.dataset.active !== "true";
      const res = await apiPost("/api/settings/update", { notifications_enabled: newState });
      if (res && res.status === "success") {
        state.settings = res.settings;
        setToggleUI("toggle-notifications", "toggle-notifications-knob", newState);
        showToast("Notifications " + (newState ? "Enabled" : "Disabled"),
          newState ? "Native Windows toast alerts are now on." : "Native Windows toast alerts are now off.",
          "brand-blue");
      }
    });
  }

  const minTrayBtn = document.getElementById("toggle-minimize-tray");
  if (minTrayBtn) {
    minTrayBtn.addEventListener("click", async () => {
      const newState = minTrayBtn.dataset.active !== "true";
      const res = await apiPost("/api/settings/update", { minimize_to_tray_on_close: newState });
      if (res && res.status === "success") {
        state.settings = res.settings;
        setToggleUI("toggle-minimize-tray", "toggle-minimize-tray-knob", newState);
        showToast("Setting Updated",
          newState ? "Closing the window will minimize to tray." : "Closing the window will exit the app.",
          "brand-blue");
      }
    });
  }

  const wpEnabled = localStorage.getItem("frosted_wallpaper_enabled") === "true";
  setToggleUI("toggle-wallpaper", "toggle-wallpaper-knob", wpEnabled);
  const wpLayer = document.getElementById("wallpaper-bg-layer");
  if (wpLayer) {
    wpLayer.style.opacity = wpEnabled ? "1" : "0";
  }
  if (wpEnabled) {
    document.body.classList.add("glass-mode-active");
  } else {
    document.body.classList.remove("glass-mode-active");
  }

  const wpBtn = document.getElementById("toggle-wallpaper");
  if (wpBtn) {
    wpBtn.addEventListener("click", () => {
      const newState = wpBtn.dataset.active !== "true";
      localStorage.setItem("frosted_wallpaper_enabled", newState ? "true" : "false");
      setToggleUI("toggle-wallpaper", "toggle-wallpaper-knob", newState);
      if (wpLayer) {
        wpLayer.style.opacity = newState ? "1" : "0";
      }
      if (newState) {
        document.body.classList.add("glass-mode-active");
      } else {
        document.body.classList.remove("glass-mode-active");
      }
      showToast(
        "Frosted Glass " + (newState ? "Active" : "Off"),
        newState ? "Desktop wallpaper ambient glass backdrop enabled." : "Solid black studio backdrop restored.",
        "brand-amber"
      );
    });
  }

  // AV Receiver Hardware Profile Settings
  const recBrandInput = document.getElementById("setting-receiver-brand");
  const recModelInput = document.getElementById("setting-receiver-model");
  const recWattsInput = document.getElementById("setting-receiver-watts");
  const recPreviewBadge = document.getElementById("badge-receiver-preview");
  const btnSaveReceiver = document.getElementById("btn-save-receiver-profile");

  const updateReceiverPreviewUI = (brand, model, watts) => {
    if (recPreviewBadge) {
      const b = (brand || "SAMSUNG").trim().toUpperCase();
      const m = (model || "HT-F453RK/XL").trim().toUpperCase();
      const w = Number(watts) || 1000;
      recPreviewBadge.innerText = `${b} ${m} • ${w}W RMS`;
    }
  };

  const initialBrand = (state.settings && state.settings.receiver_brand) || localStorage.getItem("receiver_brand") || "SAMSUNG";
  const initialModel = (state.settings && state.settings.receiver_model) || localStorage.getItem("receiver_model") || "HT-F453RK/XL";
  const initialWatts = (state.settings && state.settings.receiver_watts) || Number(localStorage.getItem("receiver_watts")) || 1000;

  if (recBrandInput) recBrandInput.value = initialBrand;
  if (recModelInput) recModelInput.value = initialModel;
  if (recWattsInput) recWattsInput.value = initialWatts;
  updateReceiverPreviewUI(initialBrand, initialModel, initialWatts);

  if (btnSaveReceiver) {
    btnSaveReceiver.addEventListener("click", async () => {
      const brand = (recBrandInput ? recBrandInput.value : "").trim().toUpperCase() || "SAMSUNG";
      const model = (recModelInput ? recModelInput.value : "").trim().toUpperCase() || "HT-F453RK/XL";
      const watts = Number(recWattsInput ? recWattsInput.value : 1000) || 1000;

      // Persist in localStorage and state for instant reactivity
      localStorage.setItem("receiver_brand", brand);
      localStorage.setItem("receiver_model", model);
      localStorage.setItem("receiver_watts", String(watts));
      if (!state.settings) state.settings = {};
      state.settings.receiver_brand = brand;
      state.settings.receiver_model = model;
      state.settings.receiver_watts = watts;

      updateReceiverPreviewUI(brand, model, watts);

      // Save to backend JSON config
      const res = await apiPost("/api/settings/update", {
        receiver_brand: brand,
        receiver_model: model,
        receiver_watts: watts
      });

      if (res && res.status === "success") {
        state.settings = { ...state.settings, ...res.settings };
      }

      showToast(
        "AV Receiver Profile Saved",
        `${brand} ${model} (${watts}W RMS) is now active for live soundstage display.`,
        "brand-amber"
      );

      // Immediately display brand on live stage screen so user sees it right away!
      const fullReceiverName = `${brand} ${model}`.trim().toUpperCase();
      setStageWatermark(fullReceiverName, "mode-brand", true);
      restartStageMarqueeTimer();
    });
  }
}

function initTabsNavigation() {
  const tabs = [
    { tab: "studio", view: "view-mixer" },
    { tab: "room-cal", view: "view-room-cal" },
    { tab: "scopes", view: "view-scopes" },
    { tab: "receiver", view: "view-receiver" },
    { tab: "settings", view: "view-settings" }
  ];

  tabs.forEach(item => {
    const btn = document.getElementById(`tab-${item.tab}`);
    if (btn) {
      btn.addEventListener("click", () => {
        tabs.forEach(t => {
          const subview = document.getElementById(t.view);
          const tabBtn = document.getElementById(`tab-${t.tab}`);
          if (subview) {
            if (t.tab === item.tab) {
              subview.classList.remove("hidden");
              subview.classList.add("flex");
            } else {
              subview.classList.add("hidden");
              subview.classList.remove("flex");
            }
          }
          if (tabBtn) {
            if (t.tab === item.tab) {
              tabBtn.className = "px-4 py-2 rounded-xl text-xs font-bold tracking-wider font-mono uppercase bg-amber-500 text-black hover:bg-amber-400 transition-all flex items-center gap-2";
            } else {
              tabBtn.className = "px-4 py-2 rounded-xl text-xs font-bold tracking-wider font-mono uppercase bg-zinc-950 border border-zinc-850 text-zinc-400 hover:text-white transition-all flex items-center gap-2";
            }
          }
        });

        if (item.tab === "scopes") {
          setTimeout(setupAllHighDpiCanvases, 50);
        }

        const helper = document.getElementById("infoHelperText");
        if (helper) {
          if (item.tab === "studio") {
            helper.innerText = "Mixer cards simulate hardware output cabinets. Each cone dynamically vibrates to show active acoustic pressure.";
          } else if (item.tab === "room-cal") {
            helper.innerText = "Acoustic Room Corrections calibrate sound phase timings to establish optimal sweet-spot focus.";
          } else if (item.tab === "scopes") {
            helper.innerText = "Real-time 6-channel acoustic diagnostic oscilloscopes visualize laser waveform, peak amplitude, and dynamic harmonic telemetry.";
          } else if (item.tab === "receiver") {
            helper.innerText = "Receiver Console manages dynamic source profiles, hardware inputs, and ambient soundstage presets.";
          } else if (item.tab === "settings") {
            helper.innerText = "Studio configuration parameters controls LFE crossovers, latency modes, and accent theme aesthetics.";
          }
        }

        state.currentView = item.tab;
        showToast("View Updated", `Switched layout viewport to ${item.tab.replace("-", " ").toUpperCase()}`, "brand-blue");
      });
    }
  });
}

let lastAppliedTopologyKey = null;

function syncTopologyIfNeeded(isStereo, deviceName) {
  const key = isStereo ? (state.maudioDualMode ? "stereo-dual" : "stereo-simple") : "surround-51";
  if (key !== lastAppliedTopologyKey) {
    applyDeviceTopology(isStereo, deviceName);
  } else {
    updateMaudioButtonUI();
  }
}

export function updateMaudioButtonUI() {
  const btn = document.getElementById("maudio-mode-btn");
  if (!btn) return;
  const isStereo = state.channelCount <= 2;

  if (!isStereo) {
    btn.classList.remove("maudio-active");
    btn.classList.add("maudio-stereo-disabled");
    btn.title = "M-Audio Dual Rig Layout (Available in Stereo 2.0 Mode only)";
    return;
  }

  btn.classList.remove("maudio-stereo-disabled");
  if (state.maudioDualMode) {
    btn.classList.add("maudio-active");
    btn.title = "M-Audio Dual Rig Active — Click to return to Standard Stereo";
  } else {
    btn.classList.remove("maudio-active");
    btn.title = "Switch to M-Audio Dual Home Theater Rig Layout (4 Towers + 2 Subs + Dual Receivers)";
  }
}

export function applyDeviceTopology(isStereo, deviceName) {
  state.channelCount = isStereo ? 2 : 6;
  if (deviceName) state.currentDeviceName = deviceName;
  lastAppliedTopologyKey = isStereo ? (state.maudioDualMode ? "stereo-dual" : "stereo-simple") : "surround-51";
  updateMaudioButtonUI();

  const surroundL = document.getElementById("card-surroundL");
  const sub = document.getElementById("card-subwoofer");
  const center = document.getElementById("card-center");
  const surroundR = document.getElementById("card-surroundR");
  const towerL = document.getElementById("card-towerL");
  const towerR = document.getElementById("card-towerR");
  const grid = document.getElementById("speakers-grid");
  const dualStage = document.getElementById("maudio-dual-stage");

  const lblStage = document.getElementById("lbl-stage-monitor");
  const lblTowerL = document.getElementById("lbl-towerL");
  const lblTowerR = document.getElementById("lbl-towerR");
  const sysMode = document.getElementById("systemMode");

  if (isStereo) {
    // Gracefully hide 5.1 surround-only baffles
    if (surroundL) surroundL.classList.add("hidden");
    if (sub) sub.classList.add("hidden");
    if (center) center.classList.add("hidden");
    if (surroundR) surroundR.classList.add("hidden");

    if (state.maudioDualMode && dualStage) {
      if (grid) {
        grid.classList.add("hidden");
        grid.classList.remove("flex", "grid");
      }
      dualStage.classList.remove("hidden");
      dualStage.classList.add("flex");

      if (lblStage) lblStage.innerText = "Acoustic Stage Monitor (M-Audio Dual 2.1 Rig)";
      if (sysMode) sysMode.innerText = "M-Audio Dual Stereo Rig";
      setStageWatermark("M-AUDIO DUAL", "mode-stereo");
    } else {
      if (dualStage) {
        dualStage.classList.add("hidden");
        dualStage.classList.remove("flex");
      }
      // Re-layout grid into a centered stereo pair
      if (grid) {
        grid.className = "relative z-10 w-full flex justify-center items-end gap-16 max-w-2xl mx-auto transition-all duration-300";
      }

      if (lblStage) lblStage.innerText = "Acoustic Stage Monitor (Stereo 2.0)";
      if (lblTowerL) lblTowerL.innerText = "Left (L)";
      if (lblTowerR) lblTowerR.innerText = "Right (R)";
      if (sysMode) sysMode.innerText = "Stereo 2.0 Mode";
      setStageWatermark("STEREO 2.0", "mode-stereo");
    }

    // Disable Dolby button & kill animations
    const ddlBtn = document.getElementById("ddl-btn");
    if (ddlBtn) {
      ddlBtn.disabled = true;
      ddlBtn.classList.remove("ddl-active");
      ddlBtn.classList.add("opacity-30", "pointer-events-none", "cursor-not-allowed");
      ddlBtn.title = "Dolby Digital Live (Unavailable for Stereo/Headphones)";
    }

    const badge = document.getElementById("badge-stream-mode");
    if (badge) {
      badge.innerText = state.maudioDualMode ? "M-AUDIO DUAL 2.1" : "STEREO 2.0";
      badge.className = "hidden px-2 py-0.5 rounded-full text-[8px] font-mono font-bold tracking-wider uppercase border transition-all duration-300 bg-zinc-800/80 text-zinc-400 border-zinc-700 cursor-default";
      badge.title = "Hardware Output: Stereo 2.0 (Headphones/Laptop Speakers)";
    }

  } else {
    // Always restore standard 6-speaker stage when switching back to 5.1 Surround
    if (dualStage) {
      dualStage.classList.add("hidden");
      dualStage.classList.remove("flex");
    }

    // Reveal all 6 speakers
    if (surroundL) surroundL.classList.remove("hidden");
    if (sub) sub.classList.remove("hidden");
    if (center) center.classList.remove("hidden");
    if (surroundR) surroundR.classList.remove("hidden");
    if (towerL) towerL.classList.remove("hidden");
    if (towerR) towerR.classList.remove("hidden");

    // Restore 6-column surround grid
    if (grid) {
      grid.className = "relative z-10 w-full grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-y-12 gap-x-6 items-end justify-center max-w-5xl mx-auto transition-all duration-300";
    }

    if (lblStage) lblStage.innerText = "Acoustic Stage Monitor";
    if (lblTowerL) lblTowerL.innerText = "Tower Left";
    if (lblTowerR) lblTowerR.innerText = "Tower Right";
    if (sysMode) sysMode.innerText = "Dolby Digital for a Hometheater";

    // Restore smart stream topology UI (Stereo 2.1 vs 5.1)
    updateStreamTopologyUI(currentStreamMode);

    // Re-enable Dolby button on 5.1 Surround devices
    const ddlBtn = document.getElementById("ddl-btn");
    if (ddlBtn) {
      ddlBtn.disabled = false;
      ddlBtn.classList.remove("opacity-30", "pointer-events-none", "cursor-not-allowed");
      ddlBtn.title = "Toggle Dolby Digital Live";
      if (state.ddlActive) {
        ddlBtn.classList.add("ddl-active");
      }
    }
  }
}

function initMaudioDualMode() {
  const mBtn = document.getElementById("maudio-mode-btn");
  if (mBtn) {
    mBtn.addEventListener("click", () => {
      if (state.channelCount > 2) {
        showToast(
          "Stereo Mode Required",
          "Switch to a Stereo (2.0) output device to enable the M-Audio Dual Home Theater layout.",
          "brand-amber"
        );
        return;
      }

      state.maudioDualMode = !state.maudioDualMode;
      localStorage.setItem("maudio_dual_stereo_mode", state.maudioDualMode ? "true" : "false");
      applyDeviceTopology(true, state.currentDeviceName);
      updateAllFadersUI();
      showToast(
        state.maudioDualMode ? "M-Audio Dual Rig Active" : "Standard Stereo View",
        state.maudioDualMode
          ? "Dual Samsung Receivers + M-Audio Splitter + 4 Towers & 2 Subwoofers engaged."
          : "Switched back to standard 2-speaker stereo view.",
        state.maudioDualMode ? "amber" : "brand-blue"
      );
    });
  }

  [
    { side: "L", id: "towerL" },
    { side: "R", id: "towerR" }
  ].forEach(({ side, id }) => {
    const dualSlider = document.getElementById(`dual-slider-${side}`);
    if (dualSlider) {
      dualSlider.addEventListener("input", (e) => {
        setUserDragging();
        const value = parseInt(e.target.value, 10);
        state.volumes[id] = value;
        const mainSlider = document.getElementById(`slider-${id}`);
        if (mainSlider) mainSlider.value = value;
        updateFaderUI(id, value);
        sendChannelVolume(channelIndexMap[id], value);
        saveUserPreset();
      });
    }

    const dualMute = document.getElementById(`dual-mute-${side}`);
    if (dualMute) {
      dualMute.addEventListener("click", () => {
        document.getElementById(`mute-chan-${id}`)?.click();
      });
    }
  });

  updateMaudioButtonUI();
}

function initWindowsAudioSync() {
  // Initialize real-time WebSocket connection
  initWebSocket({
    onMediaUpdate: (mediaData) => {
      applyMediaStatus(mediaData);
    },
    onVolumeUpdate: (volData) => {
      applyVolumeStatus(volData);
      if (typeof volData.is_stereo === "boolean") {
        applyDeviceTopology(volData.is_stereo, volData.device_name);
      }
    },
    onDeviceChanged: (devData) => {
      applyDeviceTopology(devData.is_stereo, devData.device_name);
      showToast("Output Device Switched", `${devData.device_name} (${devData.is_stereo ? "Stereo 2.0" : "5.1 Surround"})`, "brand-blue");
    },
    onDdlStatus: (ddlActive) => {
      state.ddlActive = ddlActive;
      updateDdlButtonUI();
    },
    onProfileChanged: (profile) => {
      state.settings.active_profile = profile;
      highlightPreset(profile);
    },
    onFullStatus: (fullData) => {
      if (fullData.active_profile) {
        state.settings.active_profile = fullData.active_profile;
        highlightPreset(fullData.active_profile);
      }
      if (fullData.media) {
        applyMediaStatus(fullData.media);
      }
      applyVolumeStatus({
        master: fullData.master,
        muted: fullData.muted,
        channels: fullData.channels
      });
      if (typeof fullData.is_stereo === "boolean") {
        applyDeviceTopology(fullData.is_stereo, fullData.current_device);
      }
      if (typeof fullData.ddl_active === "boolean") {
        state.ddlActive = fullData.ddl_active;
        updateDdlButtonUI();
      }
    }
  });

  // Fallback SSE listener only if WebSockets are unsupported
  if (!window.WebSocket) {
    try {
      const eventSource = new EventSource("/api/audio_stream");
      eventSource.onmessage = function (event) {
        try {
          const data = JSON.parse(event.data);
          if (data && typeof data.peak === "number") {
            state.windowsAudioPeak = state.windowsAudioPeak * 0.25 + data.peak * 0.75;
          }
        } catch (e) {}
      };
      eventSource.onerror = function () {
        eventSource.close();
        setTimeout(initWindowsAudioSync, 3000);
      };
    } catch (sseErr) {}
  }
}

// --- Cinematic Speaker Wiring Startup Sequence ---
let hasIntroRunOnce = false;

export async function runSpeakerWiringIntro() {
  if (hasIntroRunOnce) return;
  hasIntroRunOnce = true;
  state.startupAnimating = true;
  document.body.classList.add("startup-wiring");
  let sequence = [];
  ids.forEach(id => {
    state.volumes[id] = 0;
    const slider = document.getElementById(`slider-${id}`);
    if (slider) slider.value = 0;
    updateFaderUI(id, 0);
    document.getElementById(`speaker-wrapper-${id}`)?.classList.add("speaker-unit-intro-hidden");
    for (const polarity of ["pos", "neg"]) {
      document.getElementById(`wire-${polarity}-${id}`)?.classList.remove("wire-drawn");
    }
    document.getElementById(`wires-${id}`)?.classList.remove("wires-settled");
  });
  const finish = async (completed = false) => {
    state.startupAnimating = false;
    document.body.classList.remove("startup-wiring");
    ids.forEach(id => {
      const wrapper = document.getElementById(`speaker-wrapper-${id}`);
      wrapper?.classList.remove("speaker-unit-intro-hidden", "speaker-unit-intro-poweron");
      document.getElementById(`wires-${id}`)?.classList.add("wires-settled");
    });
    await updateAppStatus();
    if (completed && sequence.includes("subwoofer")) {
      document.getElementById("glow-light-subwoofer")?.classList.add("startup-bass-finish");
      setTimeout(() => document.getElementById("glow-light-subwoofer")?.classList.remove("startup-bass-finish"), 800);
    }
    if (completed) setStageWatermark("SYSTEM READY", "mode-welcome", true);
    setTimeout(() => {
      if (!isAnyMediaActive()) setStageWatermark("5.1 STANDBY", "mode-standby", true);
      else rotateStageScreen(1);
    }, 4800);
  };
  document.body.classList.remove("startup-pending");
  const timing = await apiPost("/api/startup/audio");
  if (!timing || timing.status !== "success" || !timing.active) {
    await finish();
    return;
  }
  // The backend supplies the actual endpoint order, including stereo filtering.
  sequence = timing.sequence;
  const completedChannels = new Set();
  const origin = performance.now() - timing.elapsed_ms;
  const frame = now => {
    const elapsed = now - origin;
    sequence.forEach((id, index) => {
      const local = elapsed - timing.lead_ms - index * timing.step_ms;
      if (local >= 0) {
        for (const polarity of ["pos", "neg"]) {
          document.getElementById(`wire-${polarity}-${id}`)?.classList.add("wire-drawn");
        }
      }
      if (local >= timing.draw_ms) {
        const wrapper = document.getElementById(`speaker-wrapper-${id}`);
        wrapper?.classList.remove("speaker-unit-intro-hidden");
        wrapper?.classList.add("speaker-unit-intro-poweron");
      }
      const progress = Math.max(0, Math.min(1,
        (local - timing.draw_ms - timing.reveal_ms) / timing.fade_ms));
      const value = Math.round(100 * progress * progress * (3 - 2 * progress));
      state.volumes[id] = value;
      const slider = document.getElementById(`slider-${id}`);
      if (slider) slider.value = value;
      updateFaderUI(id, value);
      if (progress >= 1 && !completedChannels.has(id)) {
        completedChannels.add(id);
        const card = document.getElementById(`slider-${id}`)?.closest(".fader-card");
        card?.classList.add("startup-channel-ready");
        setTimeout(() => card?.classList.remove("startup-channel-ready"), 650);
      }
    });
    if (elapsed < timing.lead_ms + sequence.length * timing.step_ms + 100) {
      requestAnimationFrame(frame);
    } else finish(true);
  };
  requestAnimationFrame(frame);
}

// Expose globally for pywebview window reveal and manual testing
window.runSpeakerWiringIntro = runSpeakerWiringIntro;

// DOMContentLoaded Bootstrap
document.addEventListener("DOMContentLoaded", () => {
  const urlParams = new URLSearchParams(window.location.search);
  const tokenFromUrl = urlParams.get("token");
  if (tokenFromUrl) {
    localStorage.setItem("access_token", tokenFromUrl);
  }

  const isWidget = urlParams.get("view") === "widget";
  if (isWidget) {
    document.documentElement.classList.add("widget-mode");
    document.body.classList.add("widget-mode");
    setTimeout(() => {
      const tabReceiver = document.getElementById("tab-receiver");
      if (tabReceiver) tabReceiver.click();
    }, 100);
  }

  if (tokenFromUrl) {
    const cleanUrl = window.location.protocol + "//" + window.location.host + window.location.pathname + (isWidget ? "?view=widget" : "");
    window.history.replaceState({ path: cleanUrl }, "", cleanUrl);
  }

  const skipIntro = urlParams.get("skip_intro") === "1";

  if (urlParams.get("desktop") === "1" && !skipIntro) {
    document.body.classList.add("startup-pending");
    ids.forEach(id => {
      state.volumes[id] = 0;
      const slider = document.getElementById(`slider-${id}`);
      if (slider) slider.value = 0;
      updateFaderUI(id, 0);
    });
  }
  document.body.style.opacity = "1";
  setStageWatermark("5.1 STANDBY", "mode-standby", true);
  restartStageMarqueeTimer();

  // If in browser outside pywebview, trigger intro after brief reveal delay
  setTimeout(() => {
    if (!skipIntro && urlParams.get("desktop") !== "1" && !window.pywebview && !isWidget) runSpeakerWiringIntro();
  }, 600);

  initOscilloscope();
  initPlayerCarouselAndMeters();
  animateSpeakerPulses();
  refreshDevices();
  updateAppStatus();
  initUpdater();
  initBluetooth();
  initChannelScopes();
  setInterval(pollVolumeChanges, 600);

  const devSelector = document.getElementById("deviceSelector");
  if (devSelector) {
    devSelector.addEventListener("change", onDeviceSelected);
  }

  const btnRef = document.getElementById("btnRefresh");
  if (btnRef) {
    btnRef.addEventListener("click", refreshDevices);
  }

  const testBtn = document.getElementById("test-btn");
  if (testBtn) {
    testBtn.addEventListener("click", runSequentialSweep);
  }

  // Click on stage backdrop to advance to next HUD screen item immediately
  const stageDeck = document.querySelector(".speaker-deck-stage");
  if (stageDeck) {
    stageDeck.addEventListener("click", (e) => {
      if (
        !e.target.closest("#speakers-grid") &&
        !e.target.closest("button") &&
        !e.target.closest("input") &&
        !e.target.closest("select")
      ) {
        rotateStageScreen(1);
        restartStageMarqueeTimer();
      }
    });
  }

  const btnVisMode = document.getElementById("btn-vis-mode");
  const lblVisMode = document.getElementById("lbl-vis-mode");
  if (btnVisMode) {
    btnVisMode.addEventListener("click", () => {
      if (visualizerState.mode === "waveform") {
        visualizerState.mode = "bars";
        if (lblVisMode) lblVisMode.innerText = "Spectrum";
      } else if (visualizerState.mode === "bars") {
        visualizerState.mode = "pixel";
        if (lblVisMode) lblVisMode.innerText = "Retro Dots";
      } else {
        visualizerState.mode = "waveform";
        if (lblVisMode) lblVisMode.innerText = "Waveform";
      }
    });
  }

  const formatSelector = document.getElementById("formatSelector");
  if (formatSelector) {
    formatSelector.addEventListener("change", () => {
      const selectedOption = formatSelector.options[formatSelector.selectedIndex].text;
      const sysMode = document.getElementById("systemMode");
      if (sysMode) {
        if (formatSelector.value === "dolby-digital") {
          sysMode.innerText = "Dolby Digital Live 5.1";
        } else if (formatSelector.value === "24-48000") {
          sysMode.innerText = "24-bit / 48kHz PCM";
        } else if (formatSelector.value === "24-44100") {
          sysMode.innerText = "24-bit / 44.1kHz PCM";
        } else if (formatSelector.value === "16-48000") {
          sysMode.innerText = "16-bit / 48kHz PCM";
        } else if (formatSelector.value === "16-44100") {
          sysMode.innerText = "16-bit / 44.1kHz CD";
        } else if (formatSelector.value === "16-32000") {
          sysMode.innerText = "16-bit / 32kHz FM";
        }
      }
      showToast("Audio Format Updated", `Hardware output stream configured to ${selectedOption}`, "brand-blue");
    });
  }

  ids.forEach(id => {
    const slider = document.getElementById(`slider-${id}`);
    if (slider) {
      slider.addEventListener("input", (e) => {
        setUserDragging();
        const value = parseInt(e.target.value);
        state.volumes[id] = value;
        updateFaderUI(id, value);
        const idx = channelIndexMap[id];
        sendChannelVolume(idx, value);
        saveUserPreset();
      });
    }
  });

  const masterSlider = document.getElementById("slider-master");
  if (masterSlider) {
    masterSlider.addEventListener("input", (e) => {
      setUserDragging();
      const value = parseInt(e.target.value);
      state.volumes["master"] = value;
      updateMasterUI(value);
      sendMasterVolume(value);
      saveUserPreset();
    });
  }

  const muteBtn = document.getElementById("mute-btn");
  if (muteBtn) {
    muteBtn.addEventListener("click", toggleSystemMute);
  }

  const resetBtn = document.getElementById("reset-btn");
  if (resetBtn) {
    resetBtn.addEventListener("click", resetBalance);
  }

  const btnSweep = document.getElementById("btnSweep");
  if (btnSweep) {
    btnSweep.addEventListener("click", runSequentialSweep);
  }

  initSpeakerChannelMuting();

  const screenBtn = document.getElementById("win-screen-btn");
  if (screenBtn) {
    screenBtn.addEventListener("click", async () => {
      const res = await apiPost("/api/window/switch_screen");
      if (res && res.status === "success") {
        showToast("Screen Switched", `Moved window to Display ${res.screen_index + 1} of ${res.total_screens}`, "brand-blue");
      }
    });
  }

  async function checkScreenCount() {
    try {
      const res = await apiGet("/api/window/screens");
      if (res && res.status === "success" && res.screen_count > 1) {
        if (screenBtn) {
          screenBtn.classList.remove("hidden");
        }
      } else {
        if (screenBtn) {
          screenBtn.classList.add("hidden");
        }
      }
    } catch (e) {}
  }

  checkScreenCount();

  const fullscreenBtn = document.getElementById("win-fullscreen-btn");
  const fullscreenIcon = document.getElementById("win-fullscreen-icon");
  if (fullscreenBtn) {
    fullscreenBtn.addEventListener("click", async () => {
      try {
        const res = await apiPost("/api/window/toggle_fullscreen");
        if (res && res.status === "success" && res.fullscreen !== undefined) {
          if (fullscreenIcon) {
            fullscreenIcon.className = res.fullscreen ? "fa-solid fa-compress text-[11px]" : "fa-solid fa-expand text-[11px]";
          }
          fullscreenBtn.title = res.fullscreen ? "Exit Fullscreen" : "Toggle Fullscreen";
        }
      } catch (err) {
        console.error("Failed to toggle window fullscreen:", err);
      }
    });
  }

  const minBtn = document.getElementById("win-min-btn");
  if (minBtn) {
    minBtn.addEventListener("click", () => {
      document.body.style.opacity = "0";
      setTimeout(async () => {
        await apiPost("/api/window/minimize");
        document.body.style.opacity = "1";
      }, 250);
    });
  }

  const closeBtn = document.getElementById("win-close-btn");
  if (closeBtn) {
    closeBtn.addEventListener("click", () => {
      document.body.style.opacity = "0";
      setTimeout(async () => {
        await apiPost("/api/window/close");
        document.body.style.opacity = "1";
      }, 250);
    });
  }

  initTabsNavigation();
  initRoomCalibrations();
  initReceiverConsole();
  initSettingsView();
  initSpeakerSoloHandlers();
  initSpeakerGlowHandlers();
  initEightdRotation();
  initMaudioDualMode();
  initDdlToggle();
  initSubwooferLockOverlay();
  initAppSettings();
  initAcousticPresets();
  initFilterPresets();
  initMediaPlayer();
  initWindowsAudioSync();
});

async function toggleSystemMute() {
  const res = await apiPost("/api/toggle_mute");
  if (res && res.status === "success") {
    state.isSystemMuted = res.muted;
    showToast(
      state.isSystemMuted ? "System Muted" : "System Active",
      state.isSystemMuted ? "Hardware master output silenced." : "Acoustic channels active.",
      state.isSystemMuted ? "brand-amber" : "brand-blue"
    );
    updateAppStatus();
  }
}
