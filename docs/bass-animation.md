# Bass-driven subwoofer animation

The subwoofer now uses measured playback PCM, not media-playing timers or a
low-pass filter applied to 50 Hz volume-meter updates.

* `services/bass_analyzer.py` opens only the exact selected WASAPI output's
  loopback with PyAudioWPatch. It never selects a physical microphone or silently
  switches to the default output. Ambiguous/missing endpoints disable telemetry.
* A bounded four-packet queue feeds an in-memory 2048-sample Hann-window FFT.
  Energy is measured in the nominal 25-120 Hz band at the capture sample rate.
  At 48 kHz the FFT bin spacing is about 23.4 Hz, so the band edges are approximate.
* When a standard six/eight-channel capture contains active LFE, index 3 is used;
  otherwise the stronger front-channel bass energy is used. Channels are analyzed
  independently so opposite-phase stereo bass does not cancel in a mono average.
* No PCM is stored on disk or sent over the network. Only energy, onset, source
  and availability are included in existing audio_peak WebSocket packets.
* The UI uses a 12 ms attack and 130 ms release, calculated from elapsed time.
  The cabinet stays still; cone excursion and glow use bass energy, while ripple
  intensity follows the bass onset. This is an amplitude animation, not a claim
  to reproduce physical cone motion or the instantaneous 60 Hz wave at display Hz.
* Capture suspends without WebSocket clients and reopens on selected-device
  changes. Stale capture data or disconnected telemetry decays to zero; mute
  resets the animation. No synthetic bass fallback is used.

Dependency: PyAudioWPatch==0.2.12.9 on Windows, added to requirements.txt.
The PyInstaller spec collects its package data/native binaries. An installer/EXE
was not rebuilt as part of this change. Restart the source app to load backend
changes; refresh its web page for JavaScript changes.

Verification: seven signal/capture-state tests, standalone JS timing tests and
the existing ten MCP tests passed. A read-only smoke test captured the laptop's
selected Samsung output successfully, and live WebSocket packets carried varying
stereo_bass values. That driver currently exposes two loopback channels; actual
multichannel LFE support was tested with synthetic PCM, not physical 5.1 capture.
No test tones were played and speaker volumes/presets were not changed by tests.
Driver buffering, external receivers and exclusive/encoded playback can affect
capture availability and visible sync; unavailable telemetry stays inactive.
