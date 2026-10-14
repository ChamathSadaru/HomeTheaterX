import unittest
from services.mcp_connection import connection_info, validate_public_url


class ConnectionTests(unittest.TestCase):
    def test_public_url_and_clear(self):
        self.assertEqual(validate_public_url(' https://audio.example.com/mcp '),
                         'https://audio.example.com/mcp')
        self.assertEqual(validate_public_url(''), '')

    def test_private_or_credential_urls_rejected(self):
        for value in ('http://audio.example.com/mcp', 'https://localhost/mcp',
                      'https://192.168.1.2/mcp', 'https://127.0.0.1/mcp',
                      'https://pc.local/mcp', 'https://user:secret@audio.example.com/mcp',
                      'https://audio.example.com/mcp?token=secret',
                      'https://audio.example.com/mcp#secret', None,
                      'https://audio.example.com:invalid/mcp', 'https://audio.example.com'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_public_url(value)

    def test_never_claims_connected(self):
        info = connection_info({'mcp_public_url': 'https://audio.example.com/mcp',
                                'access_token': 'do-not-return'})
        self.assertEqual(info['state'], 'saved_unverified')
        self.assertTrue(info['oauth_implemented'])
        self.assertNotIn('access_token', info)
        self.assertEqual(connection_info({})['state'], 'not_configured')
