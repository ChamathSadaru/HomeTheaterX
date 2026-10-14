"""Owner pairing key encrypted with Windows DPAPI, bound to the current user."""
import ctypes
from ctypes import wintypes
from pathlib import Path
import secrets

KEY_PATH = Path(__file__).resolve().parents[1] / '.mcp-private' / 'owner-key.bin'

class Blob(ctypes.Structure):
    _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_ubyte))]

def crypt(data, decrypt=False):
    buffer = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    result = Blob()
    fn = ctypes.windll.crypt32.CryptUnprotectData if decrypt else ctypes.windll.crypt32.CryptProtectData
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(result)):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(result.data, result.size)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.cast(result.data, ctypes.c_void_p))

def owner_key(create=False):
    if KEY_PATH.exists():
        return crypt(KEY_PATH.read_bytes(), decrypt=True).decode('ascii')
    if not create:
        return None
    KEY_PATH.parent.mkdir(exist_ok=True)
    key = secrets.token_urlsafe(32)
    encrypted = crypt(key.encode())
    try:
        with KEY_PATH.open('xb') as output:
            output.write(encrypted)
    except FileExistsError:
        return owner_key()
    return key
