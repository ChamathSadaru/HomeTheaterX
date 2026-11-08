"""One startup per app process, with recovery independent of the web view."""
import threading
import time

ORDER = (0, 1, 2, 4, 5, 3)
CHANNEL_IDS = {0: "towerL", 1: "towerR", 2: "center", 3: "subwoofer",
               4: "surroundL", 5: "surroundR"}
DRAW_MS = 800
REVEAL_MS = 600
FADE_MS = 1100
STEP_MS = 2700
LEAD_MS = 250


class StartupAudio:
    def __init__(self, backend, initialize_thread=lambda: None):
        self.backend = backend
        self.initialize_thread = initialize_thread
        self.lock = threading.RLock()
        self.active = False
        self.prepared = False
        self.started = None
        self.interface = None
        self.snapshot = []
        self.order = ()
        self.was_muted = False
        self.gate_open = False

    def prepare(self):
        with self.lock:
            if self.prepared:
                return
            self.initialize_thread()
            endpoint = self.backend.volume_interface
            if endpoint is None:
                return
            self.interface = endpoint
            self.snapshot = [endpoint.GetChannelVolumeLevelScalar(i)
                             for i in range(endpoint.GetChannelCount())]
            self.order = tuple(channel for channel in ORDER if channel < len(self.snapshot))
            self.was_muted = bool(endpoint.GetMute())
            self.prepared = self.active = True
            try:
                # Scalar zero alone is not a reliable silence gate on every driver.
                endpoint.SetMute(True, None)
                # A short fade avoids the abrupt discontinuity of an instant cut.
                for step in range(1, 9):
                    progress = step / 8
                    gain = 1 - progress * progress * (3 - 2 * progress)
                    for i, previous in enumerate(self.snapshot):
                        endpoint.SetChannelVolumeLevelScalar(i, previous * gain, None)
                    time.sleep(0.02)
            except Exception:
                self._restore(False)
                raise
            timer = threading.Timer(35, self.recover)
            timer.daemon = True
            timer.start()

    def start(self):
        with self.lock:
            self.prepare()
            if self.started is None and self.active:
                self.started = time.monotonic()
                threading.Thread(target=self._run, daemon=True).start()
            return {"status": "success", "active": self.active,
                    "sequence": [CHANNEL_IDS[channel] for channel in self.order],
                    "elapsed_ms": (time.monotonic() - self.started) * 1000 if self.started else 0,
                    "draw_ms": DRAW_MS, "reveal_ms": REVEAL_MS,
                    "fade_ms": FADE_MS, "step_ms": STEP_MS, "lead_ms": LEAD_MS}

    def _restore(self, completed):
        try:
            for i, previous in enumerate(self.snapshot):
                self.interface.SetChannelVolumeLevelScalar(i, 1.0 if completed else previous, None)
        finally:
            try:
                self.interface.SetMute(self.was_muted, None)
            finally:
                self.active = False

    def recover(self):
        self.initialize_thread()
        with self.lock:
            if self.active:
                self._restore(False)

    def _run(self):
        self.initialize_thread()
        completed = False
        last_values = [0.0] * len(self.snapshot)
        try:
            while self.active:
                elapsed = (time.monotonic() - self.started) * 1000
                with self.lock:
                    if self.backend.volume_interface is not self.interface:
                        break
                    for index, channel in enumerate(self.order):
                        if channel >= len(self.snapshot):
                            continue
                        progress = max(0, min(1, (elapsed - LEAD_MS - index * STEP_MS
                                                 - DRAW_MS - REVEAL_MS) / FADE_MS))
                        value = progress * progress * (3 - 2 * progress)
                        if value != last_values[channel]:
                            self.interface.SetChannelVolumeLevelScalar(channel, value, None)
                            last_values[channel] = value
                            if value > 0 and not self.gate_open:
                                # Release silence only after an actual channel fade begins.
                                self.interface.SetMute(self.was_muted, None)
                                self.gate_open = True
                    if elapsed >= LEAD_MS + len(self.order) * STEP_MS:
                        completed = True
                        break
                time.sleep(0.02)
        finally:
            with self.lock:
                if self.active:
                    self._restore(completed)
