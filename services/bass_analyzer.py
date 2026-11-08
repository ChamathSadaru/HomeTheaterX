"""Playback-only bass telemetry. PCM stays in bounded memory; never saved."""
import math
import queue
import threading
import time

import numpy as np


class BassAnalyzer:
    """Windowed PCM band energy, preserving channels to avoid phase cancellation."""
    def __init__(self, sample_rate=48000, channels=2, size=2048):
        if sample_rate <= 240 or channels < 1:
            raise ValueError('Invalid capture format')
        self.rate = sample_rate
        self.channels = channels
        self.size = size
        self.buffer = np.zeros((size, channels), dtype=np.float32)
        self.window = np.hanning(size).astype(np.float32)
        frequencies = np.fft.rfftfreq(size, 1 / sample_rate)
        self.band = (frequencies >= 25) & (frequencies <= 120)
        self.norm = size * float(np.sum(self.window ** 2))
        self.floor = 0.0

    def process(self, samples):
        samples = np.asarray(samples, dtype=np.float32)
        if samples.ndim != 2 or samples.shape[1] != self.channels or not len(samples):
            raise ValueError('Expected frames x capture channels')
        samples = np.nan_to_num(samples, nan=0, posinf=0, neginf=0)
        count = min(len(samples), self.size)
        self.buffer[:-count] = self.buffer[count:]
        self.buffer[-count:] = samples[-count:]
        spectrum = np.fft.rfft(self.buffer * self.window[:, None], axis=0)
        rms = np.sqrt(2 * np.sum(np.abs(spectrum[self.band]) ** 2, axis=0) / self.norm)
        # Windows standard 5.1/7.1 has LFE at index 3. Stereo loopbacks never do.
        source = 'stereo_bass'
        level = float(np.max(rms[:min(2, self.channels)]))
        if self.channels in (6, 8) and rms[3] > 0.00056:
            source, level = 'lfe', float(rms[3])
        # Fixed dBFS mapping: no automatic gain that turns silence into movement.
        energy = 0.0 if level < 0.00056 else float(np.clip((20*math.log10(level)+60)/60, 0, 1) ** 1.3)
        onset = min(1.0, max(0.0, energy-self.floor) * 2.5)
        dt = len(samples)/self.rate
        self.floor += (energy-self.floor) * (1-math.exp(-dt/0.12))
        return {'energy': energy, 'onset': onset, 'source': source, 'available': True}


def select_loopback(devices, device_name):
    """Never fall back to a microphone or a different output."""
    matches = [d for d in devices if d.get('isLoopbackDevice') and
               d['name'].removesuffix(' [Loopback]').strip() == (device_name or '').strip()]
    if len(matches) != 1:
        raise RuntimeError('Selected output has no unambiguous WASAPI loopback')
    return matches[0]


class BassCapture:
    def __init__(self):
        self.lock = threading.Lock()
        self.target = None
        self.stop_event = threading.Event()
        self.thread = None
        self.value = {'energy': 0.0, 'onset': 0.0, 'source': 'unavailable', 'available': False}
        self.updated = 0.0
        self.value_target = None
        self.error = None

    def configure(self, device_name, enabled=True):
        with self.lock:
            self.target = device_name if enabled else None
        if self.thread is None:
            self.thread = threading.Thread(target=self._run, daemon=True, name='HomeTheaterX-Bass')
            self.thread.start()

    def snapshot(self):
        with self.lock:
            if self.target and self.target == self.value_target and time.monotonic()-self.updated < .25:
                return dict(self.value)
            reason = self.error or ('starting' if self.target else 'inactive')
        return {'energy': 0.0, 'onset': 0.0, 'source': 'unavailable', 'available': False, 'reason': reason}

    def _target(self):
        with self.lock:
            return self.target

    def _run(self):
        try:
            import pyaudiowpatch as pa
        except ImportError:
            with self.lock:
                self.error = 'missing_dependency'
            print('[Bass] PyAudioWPatch unavailable; bass animation disabled.')
            return
        last_error = None
        while not self.stop_event.is_set():
            target = self._target()
            if not target:
                self.stop_event.wait(.1)
                continue
            try:
                with pa.PyAudio() as audio:
                    device = select_loopback(audio.get_loopback_device_info_generator(), target)
                    channels = int(device['maxInputChannels'])
                    rate = int(device['defaultSampleRate'])
                    analyzer = BassAnalyzer(rate, channels)
                    packets = queue.Queue(maxsize=4)

                    def callback(data, frames, timing, status):
                        packet = (time.monotonic(), data, bool(status))
                        try:
                            packets.put_nowait(packet)
                        except queue.Full:
                            try:
                                packets.get_nowait()
                            except queue.Empty:
                                pass
                            try:
                                packets.put_nowait(packet)
                            except queue.Full:
                                pass
                        return (None, pa.paContinue)

                    with audio.open(format=pa.paFloat32, channels=channels, rate=rate,
                                    input=True, input_device_index=device['index'],
                                    frames_per_buffer=max(128, int(rate*.01)),
                                    stream_callback=callback) as stream:
                        last_error = None
                        while not self.stop_event.is_set() and self._target() == target:
                            if not stream.is_active():
                                raise RuntimeError('Loopback stream stopped')
                            try:
                                captured_at, data, discontinuity = packets.get(timeout=.1)
                            except queue.Empty:
                                continue
                            if discontinuity or time.monotonic()-captured_at > .15:
                                analyzer = BassAnalyzer(rate, channels)
                                continue
                            pcm = np.frombuffer(data, dtype=np.float32).reshape(-1, channels)
                            result = analyzer.process(pcm)
                            with self.lock:
                                self.value, self.updated, self.value_target = result, captured_at, target
                                self.error = None
            except Exception as exc:
                with self.lock:
                    self.error = type(exc).__name__
                message = str(exc)
                if message != last_error:
                    print(f'[Bass] Capture unavailable: {message}')
                    last_error = message
                self.stop_event.wait(2)

    def stop(self):
        with self.lock:
            self.target = None
        self.stop_event.set()
        if self.thread:
            self.thread.join(timeout=.5)
