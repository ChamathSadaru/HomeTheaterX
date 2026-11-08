import time
import unittest
import numpy as np
from services.bass_analyzer import BassAnalyzer, BassCapture, select_loopback


class BassTests(unittest.TestCase):
    def tone(self, frequency, channels=2, amplitude=.1, opposite=False, lfe=False):
        analyzer = BassAnalyzer(48000, channels)
        signal = amplitude*np.sin(2*np.pi*frequency*np.arange(9600)/48000)
        pcm = np.zeros((len(signal), channels), dtype=np.float32)
        if lfe:
            pcm[:, 3] = signal
        else:
            pcm[:, 0] = signal
            if channels > 1:
                pcm[:, 1] = -signal if opposite else signal
        result = None
        for start in range(0, len(pcm), 480):
            result = analyzer.process(pcm[start:start+480])
        return analyzer, result

    def test_bass_vs_treble_and_noise_gate(self):
        _, bass = self.tone(60)
        _, treble = self.tone(2000)
        _, tiny = self.tone(60, amplitude=.00001)
        self.assertGreater(bass['energy'], .5)
        self.assertEqual(treble['energy'], 0)
        self.assertEqual(tiny['energy'], 0)

    def test_stereo_phase_does_not_cancel(self):
        _, normal = self.tone(60)
        _, reversed_phase = self.tone(60, opposite=True)
        self.assertAlmostEqual(normal['energy'], reversed_phase['energy'])

    def test_lfe_and_stereo_capture_formats(self):
        _, lfe = self.tone(60, channels=6, lfe=True)
        _, stereo = self.tone(60, channels=2)
        self.assertEqual(lfe['source'], 'lfe')
        self.assertGreater(lfe['energy'], .5)
        self.assertEqual(stereo['source'], 'stereo_bass')

    def test_silence_clears_energy_and_bad_input_is_finite(self):
        analyzer, _ = self.tone(60)
        for _ in range(25):
            result = analyzer.process(np.zeros((480, 2)))
        self.assertEqual(result['energy'], 0)
        self.assertLess(result['onset'], .001)
        result = BassAnalyzer().process(np.full((480, 2), np.nan))
        self.assertEqual(result['energy'], 0)

    def test_onset_is_transient(self):
        analyzer = BassAnalyzer()
        signal = .1*np.sin(2*np.pi*60*np.arange(48000)/48000)
        onsets = []
        for start in range(0, len(signal), 480):
            mono = signal[start:start+480]
            onsets.append(analyzer.process(np.column_stack((mono, mono)))['onset'])
        self.assertGreater(max(onsets[:10]), .3)
        self.assertLess(onsets[-1], .02)

    def test_no_microphone_or_fuzzy_device_fallback(self):
        device = {'name': 'Speakers [Loopback]', 'isLoopbackDevice': True}
        self.assertEqual(select_loopback([device], 'Speakers'), device)
        for devices in ([{'name':'Speakers','isLoopbackDevice':False}],
                        [device,device], [device]):
            with self.assertRaises(RuntimeError):
                select_loopback(devices, 'Other' if devices == [device] else 'Speakers')

    def test_stale_capture_and_switch_clear_snapshot(self):
        capture = BassCapture()
        capture.target = capture.value_target = 'Speakers'
        capture.value = {'energy': .8, 'onset': .5, 'available': True, 'source': 'stereo_bass'}
        capture.updated = time.monotonic()
        self.assertTrue(capture.snapshot()['available'])
        capture.updated -= 1
        self.assertEqual(capture.snapshot()['energy'], 0)
        capture.updated = time.monotonic()
        capture.target = 'Other'
        self.assertFalse(capture.snapshot()['available'])
