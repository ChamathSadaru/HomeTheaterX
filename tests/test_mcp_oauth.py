import base64
import hashlib
import unittest
import re
import tempfile
import os
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from starlette.testclient import TestClient
from mcp_server import create_server
from services.mcp_oauth import OwnerOAuth
from mcp.shared.auth import OAuthClientInformationFull


@unittest.skipUnless(os.name == 'nt', 'Windows DPAPI persistence')
class OAuthPersistenceTests(unittest.IsolatedAsyncioTestCase):
    async def test_registration_tokens_rotation_and_revocation_survive_restart(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'oauth.bin'
            origin = 'https://audio.example.com'
            first = OwnerOAuth(origin, 'test-key', path)
            client = OAuthClientInformationFull(client_id='restart-test-client',
                client_secret='test-private-client-secret',
                redirect_uris=['https://chatgpt.com/connector_platform/oauth/callback'],
                grant_types=['authorization_code','refresh_token'],response_types=['code'],
                token_endpoint_auth_method='client_secret_post',scope='audio.control')
            await first.register_client(client)
            token = first.issue(client.client_id, ['audio.control'])
            disk = path.read_bytes()
            self.assertNotIn(client.client_secret.encode(), disk)
            self.assertNotIn(token.access_token.encode(), disk)
            second = OwnerOAuth(origin, 'test-key', path)
            self.assertEqual((await second.get_client(client.client_id)).client_secret, client.client_secret)
            self.assertIsNotNone(await second.load_access_token(token.access_token))
            refresh = await second.load_refresh_token(client, token.refresh_token)
            rotated = await second.exchange_refresh_token(client, refresh, ['audio.control'])
            third = OwnerOAuth(origin, 'test-key', path)
            self.assertIsNone(await third.load_refresh_token(client, token.refresh_token))
            access = await third.load_access_token(rotated.access_token)
            self.assertIsNotNone(access)
            await third.revoke_token(access)
            fourth = OwnerOAuth(origin, 'test-key', path)
            self.assertIsNone(await fourth.load_access_token(rotated.access_token))
            self.assertIsNone(await fourth.load_refresh_token(client, rotated.refresh_token))
            with self.assertRaises(RuntimeError):
                OwnerOAuth('https://different.example.com','test-key',path)


class OAuthTests(unittest.TestCase):
    def test_complete_oauth_pkce_and_replay_rejection(self):
        origin = 'https://audio.example.com'
        key = 'test-owner-key-' + 'x'*32
        app = create_server(public_origin=origin, pairing_key=key).streamable_http_app()
        with TestClient(app, base_url=origin) as client:
            r = client.get('/mcp')
            self.assertEqual(r.status_code, 401)
            self.assertIn('resource_metadata', r.headers['www-authenticate'])
            metadata = client.get('/.well-known/oauth-authorization-server').json()
            self.assertIn('S256', metadata['code_challenge_methods_supported'])
            registration = client.post('/register', json={
                'redirect_uris': ['https://chatgpt.com/connector_platform/oauth/callback'],
                'token_endpoint_auth_method': 'none',
                'grant_types': ['authorization_code', 'refresh_token'],
                'response_types': ['code'], 'scope': 'audio.control'})
            self.assertEqual(registration.status_code, 201, registration.text)
            client_id = registration.json()['client_id']
            verifier = 'v'*64
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
            params = dict(client_id=client_id, response_type='code', scope='audio.control',
                          redirect_uri='https://chatgpt.com/connector_platform/oauth/callback',
                          code_challenge=challenge, code_challenge_method='S256', state='test-state',
                          resource=origin+'/mcp')
            r = client.get('/authorize', params=params, follow_redirects=False)
            self.assertEqual(r.status_code, 302, r.text)
            request_id = parse_qs(urlsplit(r.headers['location']).query)['request'][0]
            page = client.get('/pair', params={'request':request_id})
            self.assertEqual(page.status_code, 200)
            self.assertIn("form-action 'self' https://chatgpt.com;", page.headers['content-security-policy'])
            csrf = re.search(r'name="csrf" value="([^"]+)"', page.text).group(1)
            form = {'request':request_id,'key':key,'decision':'allow','csrf':csrf}
            wrong_origin = client.post('/pair', data=form,
                                       headers={'Origin':'https://evil.example'})
            self.assertEqual(wrong_origin.status_code,403)
            for origin_header in ({'Origin': 'null'}, {}):
                rejected = client.post('/pair', data={**form, 'csrf': 'wrong'}, headers=origin_header)
                self.assertEqual(rejected.status_code, 403)
            wrong = client.post('/pair', data={**form,'key':'wrong'},
                                headers={'Origin':origin})
            self.assertEqual(wrong.status_code,403)
            r = client.post('/pair', data=form,
                            headers={'Origin':'null'}, follow_redirects=False)
            self.assertEqual(r.status_code,303,r.text)
            query = parse_qs(urlsplit(r.headers['location']).query)
            self.assertEqual(query['state'],['test-state'])
            token_data = dict(grant_type='authorization_code',client_id=client_id,
                              code=query['code'][0],code_verifier=verifier,
                              redirect_uri=params['redirect_uri'],resource=origin+'/mcp')
            bad = client.post('/token',data={**token_data,'code_verifier':'incorrect'})
            self.assertEqual(bad.status_code,400)
            token = client.post('/token',data=token_data)
            self.assertEqual(token.status_code,200,token.text)
            self.assertEqual(client.post('/token',data=token_data).status_code,400)
            auth = {'Authorization':'Bearer '+token.json()['access_token'],
                    'Accept':'application/json, text/event-stream'}
            result = client.post('/mcp',headers=auth,json={'jsonrpc':'2.0','id':1,'method':'initialize',
                'params':{'protocolVersion':'2025-06-18','capabilities':{},'clientInfo':{'name':'test','version':'1'}}})
            self.assertEqual(result.status_code,200,result.text)
            refresh_data = dict(grant_type='refresh_token',client_id=client_id,
                                refresh_token=token.json()['refresh_token'],resource=origin+'/mcp')
            refreshed=client.post('/token',data=refresh_data)
            self.assertEqual(refreshed.status_code,200,refreshed.text)
            self.assertEqual(client.post('/token',data=refresh_data).status_code,400)

    def test_untrusted_callback_rejected(self):
        app=create_server(public_origin='https://audio.example.com',pairing_key='x'*40).streamable_http_app()
        with TestClient(app,base_url='https://audio.example.com') as client:
            r=client.post('/register',json={'redirect_uris':['https://evil.example/callback'],
                'grant_types':['authorization_code','refresh_token'],'response_types':['code']})
            self.assertEqual(r.status_code,400)
