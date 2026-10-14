"""Single-owner OAuth provider for personal development; SDK handles PKCE."""
import hashlib
import hmac
import html
import json
import os
from pathlib import Path
import secrets
import time
from urllib.parse import urlsplit, urlencode, parse_qs

from mcp.server.auth.provider import (AccessToken, AuthorizationCode, RefreshToken,
                                      AuthorizeError, RegistrationError, TokenError)
from mcp.shared.auth import OAuthToken, OAuthClientInformationFull
from starlette.responses import HTMLResponse, RedirectResponse

SCOPE = 'audio.control'


class OwnerOAuth:
    def __init__(self, origin, pairing_key, state_path=None):
        self.origin = origin.rstrip('/')
        self.resource = self.origin + '/mcp'
        self.key_hash = hashlib.sha256(pairing_key.encode()).digest()
        self.clients, self.pending, self.codes, self.access, self.refresh = {}, {}, {}, {}, {}
        self.state_path = Path(state_path) if state_path else None
        if self.state_path and self.state_path.exists():
            from services.mcp_pairing import crypt
            try:
                state = json.loads(crypt(self.state_path.read_bytes(), decrypt=True))
                if state.get('origin') != self.origin or state.get('version') != 1:
                    raise ValueError('OAuth state issuer/version mismatch')
                self.clients = {k: OAuthClientInformationFull.model_validate(v) for k, v in state['clients'].items()}
                self.access = {k: AccessToken.model_validate(v) for k, v in state['access'].items()}
                self.refresh = {k: RefreshToken.model_validate(v) for k, v in state['refresh'].items()}
                self.prune()
            except Exception as exc:
                raise RuntimeError('Cannot load encrypted OAuth state; refusing to silently discard registrations.') from exc

    def save(self):
        if not self.state_path:
            return
        from services.mcp_pairing import crypt
        state = {'version': 1, 'origin': self.origin,
                 'clients': {k: v.model_dump(mode='json') for k,v in self.clients.items()},
                 'access': {k: v.model_dump(mode='json') for k,v in self.access.items()},
                 'refresh': {k: v.model_dump(mode='json') for k,v in self.refresh.items()}}
        encrypted = crypt(json.dumps(state).encode())
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.state_path.with_name(self.state_path.name + '.' + secrets.token_hex(8) + '.tmp')
        try:
            with temporary.open('xb') as output:
                output.write(encrypted)
                output.flush()
                os.fsync(output.fileno())
            os.replace(temporary, self.state_path)
        finally:
            temporary.unlink(missing_ok=True)

    def prune(self):
        now = time.time()
        for store in (self.codes, self.access, self.refresh):
            for key, value in list(store.items()):
                if value.expires_at and value.expires_at <= now:
                    store.pop(key, None)
        for key, value in list(self.pending.items()):
            if value['expires'] <= now:
                self.pending.pop(key, None)

    async def get_client(self, client_id):
        return self.clients.get(client_id)

    async def register_client(self, client_info):
        if len(self.clients) >= 100:
            raise RegistrationError('invalid_client_metadata', 'Registration limit reached.')
        for uri in client_info.redirect_uris:
            p = urlsplit(str(uri))
            if (p.scheme != 'https' or p.hostname != 'chatgpt.com' or p.username or p.password
                    or p.fragment or p.port not in (None, 443)):
                raise RegistrationError('invalid_redirect_uri', 'Only HTTPS ChatGPT callbacks are permitted.')
        self.clients[client_info.client_id] = client_info
        self.save()

    async def authorize(self, client, params):
        self.prune()
        if params.resource != self.resource:
            raise AuthorizeError('invalid_request', 'Incorrect resource audience.')
        if set(params.scopes or [SCOPE]) != {SCOPE}:
            raise AuthorizeError('invalid_scope', 'audio.control is required.')
        if len(self.pending) >= 100:
            raise AuthorizeError('temporarily_unavailable', 'Too many authorization requests.')
        request_id = secrets.token_urlsafe(32)
        self.pending[request_id] = {'client': client, 'params': params,
                                    'expires': time.time() + 300, 'attempts': 0,
                                    'csrf': secrets.token_urlsafe(32)}
        return self.origin + '/pair?' + urlencode({'request': request_id})

    async def pair_page(self, request):
        self.prune()
        request_id = request.query_params.get('request', '')
        pending = self.pending.get(request_id)
        if not pending:
            return HTMLResponse('This authorization request has expired. Reconnect from ChatGPT.', status_code=400)
        callback = html.escape(str(pending['params'].redirect_uri))
        body = f'''<!doctype html><html><head><meta name="viewport" content="width=device-width">
        <title>Connect HomeTheaterX</title></head><body style="background:#101827;color:#e5e7eb;font:16px system-ui;padding:30px">
        <main style="max-width:520px;margin:auto"><h1>Connect HomeTheaterX</h1>
        <p>Allow ChatGPT to read audio status, change volume, mute and apply sound profiles on this laptop.</p>
        <p>Continue only if you started this connection in ChatGPT.</p>
        <p>Return address: <code>{callback}</code></p>
        <form method="post" action="/pair"><input type="hidden" name="request" value="{html.escape(request_id)}">
        <input type="hidden" name="csrf" value="{html.escape(pending['csrf'])}">
        <label>Pairing key from HomeTheaterX Settings<br><input name="key" type="password" required autocomplete="off"
        style="width:100%;box-sizing:border-box;padding:12px;margin:12px 0"></label>
        <button name="decision" value="allow" style="padding:12px">Allow audio control</button>
        <button name="decision" value="deny" style="padding:12px">Cancel</button></form></main></body></html>'''
        return HTMLResponse(body, headers={'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin',
                                           # Chromium also checks form redirect destinations.
                                           # Callback registration is restricted to chatgpt.com.
                                           'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://chatgpt.com; frame-ancestors 'none'"})

    async def pair_submit(self, request):
        self.prune()
        # Some browser/privacy flows submit forms with an absent or opaque Origin.
        # A per-request CSRF secret is mandatory below, even for same-origin posts.
        if request.headers.get('origin') not in (self.origin, None, 'null'):
            return HTMLResponse('Invalid origin.', status_code=403)
        if int(request.headers.get('content-length', '0')) > 4096:
            return HTMLResponse('Request too large.', status_code=413)
        if request.headers.get('content-type', '').split(';')[0] != 'application/x-www-form-urlencoded':
            return HTMLResponse('Unsupported form.', status_code=415)
        body = b''
        async for chunk in request.stream():
            body += chunk
            if len(body) > 4096:
                return HTMLResponse('Request too large.', status_code=413)
        form_data = parse_qs(body.decode('utf-8'), max_num_fields=5)
        if any(len(values) != 1 for values in form_data.values()):
            return HTMLResponse('Invalid form.', status_code=400)
        form = {key: values[0] for key, values in form_data.items()}
        request_id = form.get('request', '')
        pending = self.pending.get(request_id)
        if not pending:
            return HTMLResponse('Request expired.', status_code=400)
        if not hmac.compare_digest(form.get('csrf', ''), pending['csrf']):
            return HTMLResponse('Approval form expired or invalid. Reconnect from ChatGPT.', status_code=403)
        if form.get('decision') == 'deny':
            self.pending.pop(request_id, None)
            query = {'error': 'access_denied'}
        else:
            pending['attempts'] += 1
            key = form.get('key', '')
            if not isinstance(key, str) or not hmac.compare_digest(hashlib.sha256(key.encode()).digest(), self.key_hash):
                if pending['attempts'] >= 5:
                    self.pending.pop(request_id, None)
                return HTMLResponse('Pairing key rejected. Reconnect from ChatGPT and use the key from this laptop.', status_code=403)
            self.pending.pop(request_id, None)
            params = pending['params']
            code = secrets.token_urlsafe(32)
            self.codes[code] = AuthorizationCode(code=code, scopes=[SCOPE], expires_at=time.time()+120,
                client_id=pending['client'].client_id, code_challenge=params.code_challenge,
                redirect_uri=params.redirect_uri,
                redirect_uri_provided_explicitly=params.redirect_uri_provided_explicitly,
                resource=self.resource, subject='laptop-owner')
            query = {'code': code}
        params = pending['params']
        if params.state is not None:
            query['state'] = params.state
        uri = str(params.redirect_uri)
        return RedirectResponse(uri + ('&' if '?' in uri else '?') + urlencode(query), status_code=303,
                                headers={'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'})

    async def load_authorization_code(self, client, code):
        self.prune()
        item = self.codes.get(code)
        return item if item and item.client_id == client.client_id else None

    def issue(self, client_id, scopes):
        now = int(time.time())
        access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        self.access[access] = AccessToken(token=access, client_id=client_id, scopes=scopes,
            expires_at=now+3600, resource=self.resource, subject='laptop-owner')
        self.refresh[refresh] = RefreshToken(token=refresh, client_id=client_id, scopes=scopes,
            expires_at=now+86400, resource=self.resource, subject='laptop-owner')
        self.save()
        return OAuthToken(access_token=access, token_type='Bearer', expires_in=3600,
                          refresh_token=refresh, scope=' '.join(scopes))

    async def exchange_authorization_code(self, client, code):
        item = self.codes.pop(code.code, None)
        if not item or item.client_id != client.client_id or item.expires_at <= time.time():
            raise TokenError('invalid_grant', 'Authorization code expired or used.')
        return self.issue(client.client_id, item.scopes)

    async def load_refresh_token(self, client, token):
        self.prune()
        item = self.refresh.get(token)
        return item if item and item.client_id == client.client_id else None

    async def exchange_refresh_token(self, client, token, scopes):
        item = self.refresh.pop(token.token, None)
        if (not item or item.client_id != client.client_id or item.expires_at <= time.time()
                or not set(scopes).issubset(item.scopes)):
            raise TokenError('invalid_grant', 'Refresh token expired or used.')
        return self.issue(client.client_id, scopes)

    async def load_access_token(self, token):
        self.prune()
        return self.access.get(token)

    async def revoke_token(self, token):
        # Disconnect the whole client, including its outstanding refresh credentials.
        for store in (self.access, self.refresh):
            for key, item in list(store.items()):
                if item.client_id == token.client_id:
                    store.pop(key, None)
        self.save()
