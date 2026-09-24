from __future__ import annotations

import ctypes
import hashlib
import hmac
import platform
import re
import struct
import subprocess
from ctypes import wintypes
from pathlib import Path


PROCESS_QUERY_INFORMATION = 0x0400
PROCESS_VM_READ = 0x0010
MEM_COMMIT = 0x1000
PAGE_NOACCESS = 0x01
PAGE_GUARD = 0x100
READABLE_PROTECTIONS = 0xE6
PAGE_SIZE = 4096
RESERVE_SIZE = 80
CONFIG_CIPHER_NAME = b"com.Tencent.WCDB.Config.Cipher"
CONFIG_XOR_MASK = bytes.fromhex(
    "d2c7442458020000004889442450488b"
    "450048844c2448488944254048584c24"
)
HEX_LITERAL_RE = re.compile(rb"[xX]'([0-9a-fA-F]{64,192})'")


class MemoryBasicInformation(ctypes.Structure):
    _fields_ = [
        ("BaseAddress", ctypes.c_void_p),
        ("AllocationBase", ctypes.c_void_p),
        ("AllocationProtect", wintypes.DWORD),
        ("_alignment", wintypes.DWORD),
        ("RegionSize", ctypes.c_size_t),
        ("State", wintypes.DWORD),
        ("Protect", wintypes.DWORD),
        ("Type", wintypes.DWORD),
        ("_alignment2", wintypes.DWORD),
    ]


def require_windows() -> None:
    if platform.system() != "Windows":
        raise RuntimeError("process memory scanning is only supported on Windows")


def get_weixin_pids() -> list[int]:
    require_windows()
    result = subprocess.run(
        ["powershell", "-NoProfile", "-Command", "Get-Process Weixin -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id"],
        capture_output=True,
        text=True,
        check=False,
        timeout=10,
    )
    return [int(line.strip()) for line in result.stdout.splitlines() if line.strip().isdigit()]


class ProcessMemoryReader:
    def __init__(self) -> None:
        require_windows()
        self.kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self.open_process = self.kernel32.OpenProcess
        self.open_process.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        self.open_process.restype = wintypes.HANDLE
        self.close_handle = self.kernel32.CloseHandle
        self.close_handle.argtypes = [wintypes.HANDLE]
        self.close_handle.restype = wintypes.BOOL
        self.virtual_query_ex = self.kernel32.VirtualQueryEx
        self.virtual_query_ex.argtypes = [
            wintypes.HANDLE,
            ctypes.c_void_p,
            ctypes.POINTER(MemoryBasicInformation),
            ctypes.c_size_t,
        ]
        self.virtual_query_ex.restype = ctypes.c_size_t
        self.read_process_memory = self.kernel32.ReadProcessMemory
        self.read_process_memory.argtypes = [
            wintypes.HANDLE,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_size_t,
            ctypes.POINTER(ctypes.c_size_t),
        ]
        self.read_process_memory.restype = wintypes.BOOL
        self.opened_pids: set[int] = set()
        self.open_errors: dict[int, int] = {}

    def read(self, handle: int, address: int, size: int) -> bytes:
        buffer = ctypes.create_string_buffer(size)
        read = ctypes.c_size_t(0)
        ok = self.read_process_memory(handle, ctypes.c_void_p(address), buffer, size, ctypes.byref(read))
        if not ok or read.value == 0:
            return b""
        return buffer.raw[: read.value]

    def find_bytes(self, handle: int, needle: bytes, max_region_mb: int = 8) -> list[int]:
        """Find byte strings in readable committed regions, including chunk boundaries."""
        hits: list[int] = []
        address = 0
        mbi = MemoryBasicInformation()
        max_region = max_region_mb * 1024 * 1024
        while self.virtual_query_ex(handle, ctypes.c_void_p(address), ctypes.byref(mbi), ctypes.sizeof(mbi)):
            base = int(mbi.BaseAddress or 0)
            size = int(mbi.RegionSize or 0)
            address = base + size
            if (
                mbi.State != MEM_COMMIT
                or (mbi.Protect & 0xFF) & READABLE_PROTECTIONS == 0
                or mbi.Protect & (PAGE_NOACCESS | PAGE_GUARD)
                or size <= 0
            ):
                continue

            offset = 0
            overlap = b""
            while offset < size:
                chunk = self.read(handle, base + offset, min(max_region, size - offset))
                if chunk:
                    haystack = overlap + chunk
                    start = 0
                    while True:
                        pos = haystack.find(needle, start)
                        if pos < 0:
                            break
                        absolute = base + offset - len(overlap) + pos
                        if absolute >= base:
                            hits.append(absolute)
                        start = pos + 1
                    overlap = haystack[-(len(needle) - 1):] if len(needle) > 1 else b""
                else:
                    overlap = b""
                offset += min(max_region, size - offset)
        return hits

    @staticmethod
    def _probable_key(key: bytes) -> bool:
        return len(key) == 32 and len(set(key)) >= 15 and key not in {b"\x00" * 32, b"\xff" * 32}

    def scan_pid_for_key_candidates(self, pid: int) -> set[tuple[bytes, bytes | None]]:
        handle = self.open_process(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, False, pid)
        if not handle:
            self.open_errors[pid] = ctypes.get_last_error()
            return set()
        self.opened_pids.add(pid)
        candidates: set[tuple[bytes, bytes | None]] = set()
        try:
            name_addresses = self.find_bytes(handle, CONFIG_CIPHER_NAME)
            ptr_len_pairs = [struct.pack("<QQ", addr, len(CONFIG_CIPHER_NAME)) for addr in name_addresses]
            for ptr_len in ptr_len_pairs:
                for pair_address in self.find_bytes(handle, ptr_len):
                    node = self.read(handle, pair_address - 0x10, 0x50)
                    if len(node) < 0x40:
                        continue
                    if struct.unpack_from("<Q", node, 0x10)[0] not in name_addresses:
                        continue
                    if struct.unpack_from("<Q", node, 0x18)[0] != len(CONFIG_CIPHER_NAME):
                        continue

                    config_ptr = struct.unpack_from("<Q", node, 0x28)[0]
                    if not (0x10000 <= config_ptr < 0x800000000000):
                        continue
                    cipher = self.read(handle, config_ptr + 0x88, 0x28)
                    if len(cipher) < 0x18:
                        continue
                    data_ptr = struct.unpack_from("<Q", cipher, 0x8)[0]
                    data_len = struct.unpack_from("<Q", cipher, 0x10)[0]
                    if not (0 < data_len <= 1024 and 0x10000 <= data_ptr < 0x800000000000):
                        continue
                    blob = self.read(handle, data_ptr, int(data_len))
                    if len(blob) != data_len:
                        continue

                    decoded = bytes(value ^ CONFIG_XOR_MASK[i % len(CONFIG_XOR_MASK)] for i, value in enumerate(blob))
                    for match in HEX_LITERAL_RE.finditer(decoded):
                        run = match.group(1).decode("ascii").lower()
                        starts = [0]
                        if len(run) > 96:
                            starts.extend(range(0, len(run) - 63, 32))
                            starts.append(len(run) - 64)
                        for start in dict.fromkeys(starts):
                            if start + 64 > len(run):
                                continue
                            key = bytes.fromhex(run[start:start + 64])
                            if not self._probable_key(key):
                                continue
                            candidates.add((key, None))
                            if start + 96 <= len(run):
                                candidates.add((key, bytes.fromhex(run[start + 64:start + 96])))
        finally:
            self.close_handle(handle)
        return candidates


def verify_database_key(key: bytes, page1: bytes, explicit_salt: bytes | None = None) -> bool:
    if len(key) != 32 or len(page1) < PAGE_SIZE:
        return False
    salt = explicit_salt or page1[:16]
    if len(salt) != 16:
        return False
    mac_salt = bytes(value ^ 0x3A for value in salt)
    mac_key = hashlib.pbkdf2_hmac("sha512", key, mac_salt, 2, dklen=32)
    hmac_data = page1[16:PAGE_SIZE - RESERVE_SIZE + 16]
    stored_hmac = page1[PAGE_SIZE - 64:PAGE_SIZE]
    digest = hmac.new(mac_key, hmac_data, hashlib.sha512)
    digest.update(struct.pack("<I", 1))
    return hmac.compare_digest(digest.digest(), stored_hmac)


def scan_databases_keys(db_paths: list[Path]) -> dict[Path, dict[int, set[str]]]:
    if not db_paths:
        return {}
    pages = {path: path.read_bytes()[:PAGE_SIZE] for path in db_paths}
    results = {path: {} for path in db_paths}
    reader = ProcessMemoryReader()
    pids = get_weixin_pids()
    if not pids:
        raise RuntimeError("没有发现 Weixin.exe 进程。请先登录并保持 Windows 微信运行，再选择数据文件夹。")

    for pid in pids:
        candidates = reader.scan_pid_for_key_candidates(pid)
        for path, page1 in pages.items():
            matched: set[str] = set()
            for key, explicit_salt in candidates:
                if verify_database_key(key, page1, explicit_salt):
                    matched.add((key + explicit_salt).hex() if explicit_salt else key.hex())
            if matched:
                results[path][pid] = matched

    if not reader.opened_pids:
        errors = ", ".join(f"{pid}: {code}" for pid, code in reader.open_errors.items())
        raise PermissionError(
            f"发现 {len(pids)} 个 Weixin.exe 进程，但 Windows 拒绝读取它们的内存。"
            f"请让助手和微信以相同权限运行（错误码：{errors or '未知'}）。"
        )
    if not any(keys for per_process in results.values() for keys in per_process.values()):
        raise RuntimeError(
            f"已读取 {len(reader.opened_pids)}/{len(pids)} 个微信进程，但新旧两种密钥格式都未能通过数据库校验。"
            "这台机器运行的微信版本可能改变了密钥存储方式。"
        )
    return results


def scan_database_keys(db_path: Path) -> dict[int, set[str]]:
    return scan_databases_keys([db_path]).get(db_path, {})
