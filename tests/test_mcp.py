import asyncio
import json
import os
from pathlib import Path
import sys
import threading
import unittest
import socket
import subprocess
import httpx
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from services.mcp_bridge import AudioBridge


class FakeAPI(BaseHTTPRequestHandler):
    volume = 20
    muted = False
    profile = 'User'
    calls = []

    def log_message(self, *args):
        pass

    def reply(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path != '/api/status':
            return self.reply({'status': 'error'}, 404)
        self.reply({'status': 'success', 'master_volume': type(self).volume,
                    'muted': type(self).muted, 'active_profile': type(self).profile,
                    'access_token': 'must-not-leak'})

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        type(self).calls.append((self.path, data))
        if self.path == '/api/master_volume':
            type(self).volume = data['volume']
        elif self.path == '/api/set_mute':
            type(self).muted = data['enabled']
        elif self.path == '/api/profile/apply':
            type(self).profile = data['profile']
        else:
            return self.reply({'status': 'error'}, 404)
        self.reply({'status': 'success'})


class MCPTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        cls.api = ThreadingHTTPServer(('127.0.0.1', 0), FakeAPI)
        cls.thread = threading.Thread(target=cls.api.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f'http://127.0.0.1:{cls.api.server_port}'

    @classmethod
    def tearDownClass(cls):
        cls.api.shutdown()
        cls.api.server_close()
        cls.thread.join()

    async def test_adapter_validation_and_redaction(self):
        bridge = AudioBridge(self.url)
        for invalid in (-1, 101, True, 30.5, '30'):
            with self.assertRaises(ValueError):
                await bridge.volume(invalid)
        with self.assertRaises(ValueError):
            await bridge.profile('Unknown')
        self.assertNotIn('access_token', await bridge.status())
        await bridge.mute(True)
        self.assertTrue((await bridge.mute(True))['muted'])
        await bridge.mute(False)
        with self.assertRaises(RuntimeError):
            await bridge.request('/missing')

    async def test_real_stdio_protocol(self):
        root = Path(__file__).resolve().parents[1]
        params = StdioServerParameters(command=sys.executable,
                                      args=[str(root/'mcp_server.py'), '--backend-url', self.url],
                                      env=dict(os.environ))
        async with stdio_client(params) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                tools = (await session.list_tools()).tools
                self.assertEqual({t.name for t in tools},
                                 {'get_audio_status', 'list_profiles', 'set_volume', 'set_mute', 'apply_profile'})
                self.assertTrue(next(t for t in tools if t.name == 'get_audio_status').annotations.readOnlyHint)
                bad = await session.call_tool('set_volume', {'level': 101})
                self.assertTrue(bad.isError)
                good = await session.call_tool('set_volume', {'level': 30})
                self.assertFalse(good.isError)
                self.assertEqual(good.structuredContent['master_volume'], 30)
                profile = await session.call_tool('apply_profile', {'name': 'Music'})
                self.assertFalse(profile.isError)
                self.assertEqual(profile.structuredContent['active_profile'], 'Music')
                mute = await session.call_tool('set_mute', {'enabled': True})
                self.assertTrue(mute.structuredContent['muted'])
                self.assertNotIn('must-not-leak', str(good))

    def test_loopback_only(self):
        for url in ('https://example.com', 'http://192.168.1.2',
                    'http://localhost/api', 'http://user:pass@localhost',
                    'http://localhost?x=1'):
            with self.assertRaises(ValueError):
                AudioBridge(url)

    async def test_http_authentication_and_protocol(self):
        root = Path(__file__).resolve().parents[1]
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        token = 'test-only-secret-' + 'x' * 32
        env = dict(os.environ, HTX_MCP_TOKEN=token)
        process = subprocess.Popen([sys.executable, str(root/'mcp_server.py'),
                                    '--transport', 'streamable-http', '--port', str(port),
                                    '--backend-url', self.url], env=env,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            async with httpx.AsyncClient(trust_env=False, timeout=2) as client:
                url = f'http://127.0.0.1:{port}/mcp'
                for _ in range(50):
                    try:
                        response = await client.get(url)
                        break
                    except httpx.ConnectError:
                        await asyncio.sleep(.1)
                else:
                    self.fail('HTTP MCP listener did not start')
                self.assertEqual(response.status_code, 401)
                response = await client.post(url, headers={'Authorization': 'Bearer wrong'}, json={})
                self.assertEqual(response.status_code, 401)
                headers = {'Authorization': 'Bearer ' + token,
                           'Accept': 'application/json, text/event-stream'}
                response = await client.post(url, headers=headers, json={
                    'jsonrpc': '2.0', 'id': 1, 'method': 'initialize',
                    'params': {'protocolVersion': '2025-06-18', 'capabilities': {},
                               'clientInfo': {'name': 'test', 'version': '1'}}})
                self.assertEqual(response.status_code, 200, response.text)
                self.assertIn('serverInfo', response.json()['result'])
        finally:
            process.terminate()
            await asyncio.to_thread(process.wait, 5)


if __name__ == '__main__':
    unittest.main()
