"""Allowlisted loopback API adapter; never imports Windows audio/COM objects."""
import asyncio
import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler

PROFILES = ('Movie', 'Music', 'Game', 'Night', 'Concert', 'Vocal', 'Sports', 'Club', 'User')


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class AudioBridge:
    def __init__(self, url='http://127.0.0.1:5000'):
        parts = urlsplit(url)
        if (parts.scheme != 'http' or parts.hostname not in ('127.0.0.1', 'localhost', '::1')
                or parts.username or parts.password or parts.path not in ('', '/')
                or parts.query or parts.fragment):
            raise ValueError('Backend must be a loopback HTTP origin.')
        self.url = url.rstrip('/')
        self.opener = build_opener(ProxyHandler({}), NoRedirect())
        self.lock = asyncio.Lock()

    def _request(self, path, payload=None):
        body = json.dumps(payload).encode() if payload is not None else None
        req = Request(self.url + path, data=body, headers={'Content-Type': 'application/json'})
        try:
            with self.opener.open(req, timeout=8) as response:
                data = json.load(response)
        except HTTPError as exc:
            raise RuntimeError(f'HomeTheaterX rejected the request (HTTP {exc.code}).') from None
        except (URLError, TimeoutError, OSError):
            raise RuntimeError('HomeTheaterX is unavailable. Start the app and check its HTTP port.') from None
        if not isinstance(data, dict) or data.get('status') != 'success':
            raise RuntimeError('HomeTheaterX could not complete the operation.')
        return data

    async def request(self, path, payload=None):
        return await asyncio.to_thread(self._request, path, payload)

    async def status(self):
        data = await self.request('/api/status')
        # Explicit allowlist prevents future API additions from leaking credentials.
        keys = ('active_device', 'channel_count', 'master_volume', 'muted',
                'channel_volumes', 'active_profile', 'active_preset')
        return {key: data[key] for key in keys if key in data}

    async def volume(self, level):
        if isinstance(level, bool) or not isinstance(level, int) or not 0 <= level <= 100:
            raise ValueError('Volume must be an integer from 0 to 100.')
        async with self.lock:
            await self.request('/api/master_volume', {'volume': level})
            return await self.status()

    async def mute(self, enabled):
        if not isinstance(enabled, bool):
            raise ValueError('Mute must be true or false.')
        async with self.lock:
            await self.request('/api/set_mute', {'enabled': enabled})
            return await self.status()

    async def profile(self, name):
        if name not in PROFILES:
            raise ValueError('Choose one of the listed profiles.')
        async with self.lock:
            await self.request('/api/profile/apply', {'profile': name})
            # Existing backend uses short asynchronous volume ramps.
            await asyncio.sleep(.35)
            return await self.status()
