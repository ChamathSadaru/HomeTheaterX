"""Saved connection information only; never claims an endpoint is online."""
import ipaddress
from urllib.parse import urlsplit


def validate_public_url(value):
    if not isinstance(value, str):
        raise ValueError('Enter an HTTPS MCP URL.')
    value = value.strip()
    if not value:
        return ''
    if len(value) > 2048 or any(c.isspace() or ord(c) < 32 for c in value):
        raise ValueError('Enter a valid HTTPS MCP URL.')
    try:
        p = urlsplit(value)
        port = p.port
        host = (p.hostname or '').lower().rstrip('.')
    except ValueError:
        raise ValueError('Enter a valid HTTPS MCP URL.') from None
    if (p.scheme != 'https' or not host or p.username or p.password or p.query or p.fragment
            or not p.path or host == 'localhost' or host.endswith(('.localhost', '.local'))
            or '.' not in host):
        raise ValueError('Use a public HTTPS MCP URL without tokens or credentials.')
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address and not address.is_global:
        raise ValueError('A private IP cannot be used as a ChatGPT connection URL.')
    return value


def connection_info(settings):
    value = settings.get('mcp_public_url', '')
    try:
        value = validate_public_url(value)
    except ValueError:
        value = ''
    return {'public_url': value, 'state': 'saved_unverified' if value else 'not_configured',
            'oauth_implemented': True}
