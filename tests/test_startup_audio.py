import time
import unittest
import ast
from pathlib import Path
from unittest.mock import patch

from services.startup_audio import StartupAudio


class Endpoint:
    def __init__(self, count):
        self.values = [0.42] * count
        self.writes = []
        self.muted = False

    def GetMute(self):
        return self.muted

    def SetMute(self, muted, _):
        self.muted = bool(muted)

    def GetChannelCount(self):
        return len(self.values)

    def GetChannelVolumeLevelScalar(self, index):
        return self.values[index]

    def SetChannelVolumeLevelScalar(self, index, value, _):
        self.values[index] = value
        self.writes.append((index, value))


class StartupTests(unittest.TestCase):
    def test_supervisor_does_not_activate_audio_at_import(self):
        tree = ast.parse((Path(__file__).resolve().parents[1] / 'web_server.py').read_text())

        def check(node, owner=None):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                owner = node.name
            if (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
                    and isinstance(node.func.value, ast.Name)
                    and node.func.value.id == 'backend'
                    and node.func.attr in ('refresh_devices', 'activate_device')):
                self.assertEqual(owner, 'main', 'Supervisor must not acquire audio endpoints')
            for child in ast.iter_child_nodes(node):
                check(child, owner)

        check(tree)

    def make(self, count):
        backend = type('Backend', (), {})()
        backend.volume_interface = Endpoint(count)
        return backend, StartupAudio(backend)

    def test_prepare_and_recovery_preserve_previous_levels(self):
        backend, startup = self.make(6)
        startup.prepare()
        self.assertEqual(backend.volume_interface.values, [0] * 6)
        self.assertTrue(backend.volume_interface.muted)
        writes = backend.volume_interface.writes
        first_channel = [value for index, value in writes if index == 0]
        self.assertGreater(first_channel[0], 0)
        self.assertEqual(first_channel[-1], 0)
        self.assertEqual(first_channel, sorted(first_channel, reverse=True))
        startup.recover()
        self.assertEqual(backend.volume_interface.values, [0.42] * 6)
        self.assertFalse(startup.active)
        self.assertFalse(backend.volume_interface.muted)

    def test_stereo_and_surround_complete_once(self):
        for count in (2, 6):
            backend, startup = self.make(count)
            with patch.multiple('services.startup_audio', LEAD_MS=0, DRAW_MS=2,
                                REVEAL_MS=2, FADE_MS=10, STEP_MS=30):
                startup.prepare()
                backend.volume_interface.writes.clear()
                response = startup.start()
                self.assertEqual(response['sequence'], ['towerL', 'towerR'] if count == 2 else
                                 ['towerL', 'towerR', 'center', 'surroundL', 'surroundR', 'subwoofer'])
                first_start = startup.started
                startup.start()
                self.assertEqual(startup.started, first_start)
                deadline = time.monotonic() + 2
                while startup.active and time.monotonic() < deadline:
                    time.sleep(0.01)
                self.assertFalse(startup.active)
                self.assertEqual(backend.volume_interface.values, [1] * count)
                positive_order = list(dict.fromkeys(i for i, value in
                    backend.volume_interface.writes if value > 0))
                self.assertEqual(positive_order, [i for i in (0, 1, 2, 4, 5, 3) if i < count])

    def test_existing_mute_is_preserved(self):
        backend, startup = self.make(2)
        backend.volume_interface.muted = True
        startup.prepare()
        startup.recover()
        self.assertTrue(backend.volume_interface.muted)

    def test_device_change_restores_original_endpoint(self):
        backend, startup = self.make(2)
        original = backend.volume_interface
        startup.prepare()
        backend.volume_interface = Endpoint(6)
        startup.start()
        deadline = time.monotonic() + 1
        while startup.active and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertEqual(original.values, [0.42, 0.42])
        self.assertEqual(backend.volume_interface.values, [0.42] * 6)


if __name__ == '__main__':
    unittest.main()
