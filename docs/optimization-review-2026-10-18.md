# HomeTheaterX optimization and reliability review

Reviewed: 18 October 2026. Source review of the current working tree, including
uncommitted changes. No application source was changed for this review.

The existing ten automated tests passed against their fake backend. They cover
MCP protocol, authentication, validation and encrypted OAuth persistence, not
physical audio behaviour or installer success. CPU, memory, startup time and
audio latency were not profiled; performance improvements below are proposals,
not measured savings.

## Assessment

The desktop/web/backend separation is useful and worth retaining. The existing
MCP adapter reuses the API, scopes its tools and keeps Windows dependencies out
of the companion. The largest immediate gains are correctness and predictable
installation, followed by reducing unnecessary polling, rendering and COM work.
Changing frameworks or introducing microservices is unnecessary at this stage.

## Release blockers and correctness

1. **Live volume synchronisation has a concrete type error.**
   `audio_backend.py:338` returns a list, while
   `services/websocket_service.py:333` uses `channel_vols.items()`. Once a client
   connects, this raises; the broad exception handler sleeps and hides the
   failure. Use one canonical list contract and `tuple(channel_vols)` for this
   snapshot. Add a test that actually runs the broadcaster and receives changes.

2. **Master-volume control conflicts with the 5.1 lock.**
   `audio_backend.py:190` sets multichannel output to 100%, and the loop at
   `205-225` restores it every 150 ms. UI/MCP master-volume commands and the
   Night profile can therefore be immediately undone. Choose a product policy:
   explicit receiver mode with visible hardware-lock status and unsupported
   master commands, or an opt-in lock with a genuine controllable software gain.
   Do not silently force all multichannel users to full master volume.

3. **Sweet-spot timing compensation delays the wrong speakers.**
   `services/api_handler.py:666-675` converts distance to propagation time, then
   subtracts the minimum. For alignment, added delay should be
   `(maximum_distance - this_distance) / speed_of_sound`; the nearest speaker
   needs more added delay, and the farthest needs zero. Current logic adds delay
   to the already later-arriving speaker. `services/apo_service.py:81-105` repeats
   minimum subtraction. Define milliseconds once, normalize once, and test total
   travel time plus applied delay, with clipping/rounding tolerances. The current
   x10 integer convention is converted back by /10 in the writer; that conversion
   itself is not the issue. Room-map geometry is an estimate, not microphone
   measurement.

4. **The sounddevice fallback cannot run.**
   `audio_backend.py:83,125,127` references `sd` without importing sounddevice as
   sd. Import it explicitly in the fallback or module. Add a test that forces
   Pycaw enumeration to fail, rather than testing only the normal path.

5. **Fresh APO installation does not reliably deploy the app's DSP files.**
   In `setup.iss`, template deployment is in [Files], while dependency installation
   is in [Run]. On a new machine the APO directory can be absent when files are
   processed. Install/verify APO first and deploy the owned configuration after
   it completes. Existing installations need a backup and an app-specific Include,
   not wildcard replacement of the user's entire root config. Detect the actual
   APO path and DeviceSelector as well as legacy Configurator.

6. **Bass-management filenames disagree.**
   `services/apo_service.py:73` references BassManagement.txt; the bundled template
   and installer use BassManagement..txt. Unify a canonical filename and verify
   every Include target in both fresh-install and upgrade tests.

7. **Media seek is not forwarded end to end.**
   The frontend sends position with media_control, but the WebSocket handler
   calls `_control_media_safe(action)` without the position, and the HTTP handler
   calls `control_windows_media(action)` similarly. The media service accepts
   position_seconds. Pass and validate that value through both transports.

## Security and distribution

8. **Replace the shared default LAN access token.**
   `config_manager.py` and both servers contain the same default credential.
   Generate a unique installation secret; bind HTTP/WebSocket to loopback by
   default and make LAN control explicit. Do not print the extracted credential:
   `services/api_handler.py:100` currently logs it. Remove secrets from settings
   responses and discourage query-string tokens. The private static-file
   containment fix already present is useful, but does not solve these issues.

9. **Protect local API writes from browser-origin attacks.**
   Loopback currently bypasses authentication. Check Host and Origin on relevant
   local browser endpoints, require a per-session anti-CSRF credential for writes,
   restrict request content types, and preserve same-origin desktop operation.
   Apply consistent validation/limits to HTTP and WebSocket; the WS command path
   currently bypasses some HTTP channel-lock and input validation behaviour.

10. **Restrict and verify software updates.**
    `services/api_handler.py:1064` accepts a client-supplied download URL.
    `services/update_service.py:133-166` downloads it, and `apply_update_and_restart`
    launches the resulting file. Bind downloads to a selected trusted release
    asset, allowlist destinations/redirects, and verify an expected signed
    publisher before execution. Keep TLS validation enabled as it is today.
    Handle partial downloads and return actual install/download errors rather
    than wrapping every inner result in an outer success.

11. **Audit tracked signing material and runtime data.**
    Git tracks HomeTheaterX_codesign.pfx, config.json, crash_log.txt, numerous pyc
    files and build intermediates. A PFX is a potentially sensitive key container;
    its presence alone does not establish that a usable private key leaked.
    Establish what it contains and who could access repository history; rotate
    a real exposed signing key if necessary. Store signing secrets outside the
    checkout, and untrack runtime/build files intentionally. Existing ignore
    patterns do not remove already tracked files.

12. **Move writable settings out of Program Files.**
    `config_manager.py:20` stores settings next to the executable, while the
    installer defaults to Program Files. Ordinary launches can fail to save,
    and `_save` currently catches/logs the failure while callers report success.
    Put user settings in LocalAppData, machine-owned DSP state in an explicitly
    managed location, use an elevated narrow helper only when needed, and surface
    failed writes. Avoid running the HTTP-facing desktop application elevated.

13. **Make config/DSP writes atomic and serialized.**
    Settings currently truncate-write JSON. APO services do read/modify/write on
    the same config from threaded HTTP handlers without a shared transaction.
    Use temporary files plus atomic replacement, backups, schema validation and
    a shared APO writer lock. Debounce rapid calibration changes and serialize
    overlapping effects so concurrent updates cannot silently replace each other.

## Performance improvements

14. **Own audio COM interfaces on a dedicated worker.**
    `safe_coinit` is called by many getters and mutations and never balances its
    initialization in this module. Shared endpoint interfaces are used across
    HTTP threads, the WS loop, volume-lock threads and ramp threads. Introduce a
    COM-initialized audio worker that owns its interfaces, accepts queued actions
    and publishes immutable snapshots. Initialize/uninitialize once per worker
    lifetime, and use proper marshaling if crossing apartments is unavoidable.
    Cancel old ramps before device switching; otherwise closures can write to a
    newly selected device mid-ramp.

15. **Cache media metadata and artwork.**
    `services/media_service.py:3-46` obtains a session manager and reads/base64
    encodes artwork for each status request. WS polls about every 350 ms and
    uses a worker plus a new asyncio run. Cache the session and artwork by track
    identity; deliver artwork once per change or by URL/hash, and timeline deltas
    separately. The existing frontend HTTP fallback correctly skips requests
    while WS is connected; it is not duplicate network polling in that state.

16. **Make telemetry and animation demand-driven.**
    Peak packets are generated around 50 Hz while clients exist. Negotiate a
    lower-rate/paused subscription for tray-only, hidden, disconnected and idle
    views; offer an optional high-quality setting. A 20-30 Hz telemetry stream
    with frame-rate UI interpolation is a candidate to benchmark, not a guaranteed
    equivalent. The channel-scope renderer already skips drawing hidden panels;
    the main scope/speaker animation loops need comparable visibility handling.
    Use document visibility plus native show/hide events because closing to tray
    may not behave like a background browser tab.

17. **Move spatial rotation timing out of browser HTTP timers.**
    `web/js/audio_effects.js` repeatedly writes multiple channel levels from an
    async setInterval (8D runs every 80 ms). Slow requests can overlap; tray
    behaviour and multiple clients can make control unpredictable. Let the UI
    send start/stop/speed commands and keep the actual schedule in one backend
    owner or supported DSP mechanism. Until then use a single in-flight request
    and latest-value coalescing, with deterministic cancellation/restore.

18. **Keep visualizations honest and avoid zero-value fallback errors.**
    Main/channel scopes use synthetic sine patterns and simulated peaks even
    though they are labelled diagnostic/acoustic scopes. Peak data does not
    establish waveform samples, frequency bands or phase. Label decorative
    output as a visualizer, or implement real PCM capture/FFT for diagnostic
    claims. `channel_scopes.js` uses `volume || 80` and `master || 100`, so zero
    becomes a nonzero visual volume; use nullish defaults. Cache DOM/context
    lookups, cap device-pixel ratio where appropriate and profile blur/glow cost.

19. **Bundle frontend resources for production.**
    `web/index.html:10,14` depends on a Tailwind CDN script and remote icon CSS.
    Build the required CSS ahead of time and ship local icons/fonts. This avoids
    runtime CSS generation and network-dependent first-run appearance. Split the
    large app coordinator by concern and lazily initialize heavy secondary views
    only after measuring startup and navigation cost.

20. **Do not block first paint on Dolby automation.**
    `web_server.py:157-184` waits for a Dolby callback to reveal the hidden GUI.
    The Dolby service drives English Sound/Properties windows with retries;
    exception paths in its async wrapper can omit the callback entirely. Show
    the usable dashboard first, check Dolby independently with a timeout and
    explicit unknown/unsupported/error states, and never fall back to toggling
    the first device when an exact endpoint cannot be identified.

## Structure, testing and operations

21. Put actions/status in a common service layer rather than growing the large
    HTTP handler. HTTP, WebSocket, tray and MCP should share validated commands,
    lock policies, completion semantics and emitted events. A bigger framework
    is not required to achieve this.
22. Use stable endpoint IDs rather than friendly-name substring matching. Preserve
    the user's selected output unless follow-system-default is explicitly on;
    the current WS poll can switch back to Windows' default after manual selection.
23. Reuse bounded executors for media operations, set HTTP/WS body and connection
    limits/timeouts, and add send backpressure/slow-client eviction. Keep COM work
    off the asyncio loop. Avoid silent exception loops: structured, rate-limited
    logs should identify a failing service without credentials or huge artwork.
24. Add release checks before building: pure calculation tests for calibration,
    fake-interface audio tests, HTTP/WS contract tests, no-device tests, preset
    rollback tests, installer fresh/upgrade/uninstall smoke tests, and a small
    real-device matrix. Pin a validated dependency set; requirements currently
    omit directly used pywinauto and WinRT packages. PyInstaller hidden imports
    do not install dependencies. Update README's obsolete no-test-suite note.
25. Keep MCP optional and managed by the app with real running/offline/auth status,
    credential rotation/revocation and explicit tool completion. Its fixed 350 ms
    sleep after a profile is not proof the hardware finished. Do not add a hosted
    relay before the audio actions and persistence contracts are dependable.

## Suggested order

1. Fix list snapshot, volume-lock policy, calibration direction, fallback import,
   seek forwarding and tests. No UI redesign needed.
2. Fix installer/APO ownership, writable settings, atomic writes and token/update
   security before wider distribution.
3. Add audio worker/snapshots, artwork caching, visibility-aware rendering and
   backend-owned spatial rotation. Measure before and after each change.
4. Finish guided setup/repair and improve MCP/remote lifecycle afterwards.

## Measurements to collect

Record cold start-to-interactive, idle/tray CPU and memory, CPU while all meters
are active, packets/bytes per second, artwork payload size, active thread count,
UI frame times, command-to-hardware confirmation, reconnect time, and correctness
after device unplug/switch, sleep/wake and backend restart. Exercise desktop-only,
one remote client and two concurrent clients. Use baseline and target values from
the same machine, output driver and build; avoid inventing percentage savings.
