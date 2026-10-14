"""HomeTheaterX opt-in MCP companion. Default: stdio for a secure tunnel."""
import argparse
import os
from typing import Annotated, Literal, Any

from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations
from pydantic import Field
from services.mcp_bridge import AudioBridge, PROFILES


def create_server(backend_url='http://127.0.0.1:5000', port=8000, public_origin=None, pairing_key=None, state_path=None):
    bridge = AudioBridge(backend_url)
    auth_kwargs = {}
    provider = None
    if public_origin:
        from services.mcp_oauth import OwnerOAuth, SCOPE
        from mcp.server.auth.settings import AuthSettings, ClientRegistrationOptions, RevocationOptions
        from mcp.server.transport_security import TransportSecuritySettings
        from urllib.parse import urlsplit
        provider = OwnerOAuth(public_origin, pairing_key, state_path=state_path)
        auth_kwargs = dict(auth_server_provider=provider,
            auth=AuthSettings(issuer_url=public_origin, resource_server_url=public_origin+'/mcp',
                validate_token_resource=True, required_scopes=[SCOPE],
                client_registration_options=ClientRegistrationOptions(enabled=True,
                    valid_scopes=[SCOPE], default_scopes=[SCOPE]),
                revocation_options=RevocationOptions(enabled=True)),
            transport_security=TransportSecuritySettings(allowed_hosts=[urlsplit(public_origin).netloc,
                f'127.0.0.1:{port}', f'localhost:{port}'],
                allowed_origins=[public_origin, 'https://chatgpt.com']))
    server = FastMCP('HomeTheaterX', host='127.0.0.1', port=port,
                     stateless_http=True, json_response=True,
                     **auth_kwargs,
                     instructions='Control this laptop audio only when requested. Read status first. '
                     'Profiles adjust channel and master volume; they do not verify APO or Dolby. '
                     'Report tool errors instead of claiming success.')
    read = ToolAnnotations(readOnlyHint=True, destructiveHint=False, openWorldHint=False)
    write = ToolAnnotations(readOnlyHint=False, destructiveHint=False,
                            idempotentHint=True, openWorldHint=False)

    @server.tool(annotations=read)
    async def get_audio_status() -> dict[str, Any]:
        """Read the selected device, actual volume, mute and active profile."""
        return await bridge.status()

    @server.tool(annotations=read)
    async def list_profiles() -> dict[str, Any]:
        """List existing soundstage volume profiles (not DSP effect presets)."""
        return {'profiles': list(PROFILES)}

    @server.tool(annotations=write)
    async def set_volume(level: Annotated[int, Field(strict=True, ge=0, le=100)]) -> dict[str, Any]:
        """Set master output volume to 0-100 percent and return actual device state."""
        return await bridge.volume(level)

    @server.tool(annotations=write)
    async def set_mute(enabled: Annotated[bool, Field(strict=True)]) -> dict[str, Any]:
        """Set mute explicitly; repeating the same request does not toggle it."""
        return await bridge.mute(enabled)

    @server.tool(annotations=write)
    async def apply_profile(name: Literal['Movie', 'Music', 'Game', 'Night', 'Concert',
                                         'Vocal', 'Sports', 'Club', 'User']) -> dict[str, Any]:
        """Apply a soundstage profile. This can also change master volume."""
        return await bridge.profile(name)

    if provider:
        @server.custom_route('/pair', methods=['GET'])
        async def pair_page(request):
            return await provider.pair_page(request)

        @server.custom_route('/pair', methods=['POST'])
        async def pair_submit(request):
            return await provider.pair_submit(request)
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--backend-url', default=os.getenv('HTX_BACKEND_URL', 'http://127.0.0.1:5000'))
    parser.add_argument('--transport', choices=('stdio', 'streamable-http'), default='stdio')
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--public-origin', help='HTTPS origin provided by the tunnel; enables OAuth')
    args = parser.parse_args()
    if args.public_origin:
        from services.mcp_connection import validate_public_url
        from services.mcp_pairing import owner_key
        from urllib.parse import urlsplit
        origin = args.public_origin.rstrip('/')
        validate_public_url(origin+'/mcp')
        if urlsplit(origin).path:
            parser.error('public-origin must be an HTTPS origin without a path.')
        if args.transport != 'streamable-http':
            parser.error('OAuth requires streamable-http.')
        from pathlib import Path
        import hashlib
        state_path = Path(__file__).parent / '.mcp-private' / ('oauth-' + hashlib.sha256(origin.encode()).hexdigest()[:24] + '.bin')
        server = create_server(args.backend_url, args.port, origin, owner_key(create=True), state_path)
        import uvicorn
        uvicorn.run(server.streamable_http_app(), host='127.0.0.1', port=args.port,
                    access_log=False, proxy_headers=False)
        return
    server = create_server(args.backend_url, args.port)
    if args.transport == 'stdio':
        server.run(transport='stdio')
    else:
        # HTTP is local-only and always authenticated. Do not expose the desktop API.
        import hmac
        import uvicorn
        from starlette.responses import JSONResponse
        token = os.getenv('HTX_MCP_TOKEN', '')
        if len(token) < 32:
            parser.error('HTTP requires HTX_MCP_TOKEN with at least 32 characters.')
        app = server.streamable_http_app()

        class BearerGate:
            async def __call__(self, scope, receive, send):
                if scope['type'] != 'http':
                    return await app(scope, receive, send)
                headers = dict(scope.get('headers', []))
                if not hmac.compare_digest(headers.get(b'authorization', b''),
                                           ('Bearer ' + token).encode()):
                    return await JSONResponse({'error': 'unauthorized'}, status_code=401)(scope, receive, send)
                await app(scope, receive, send)

        uvicorn.run(BearerGate(), host='127.0.0.1', port=args.port)


if __name__ == '__main__':
    main()
