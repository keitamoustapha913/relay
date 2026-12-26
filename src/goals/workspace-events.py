"""Optional Linux observer. Read directory notifications only, never file data."""
import ctypes
import json
import os
import struct
import sys

libc = ctypes.CDLL(None)
fd = libc.inotify_init1(os.O_NONBLOCK | os.O_CLOEXEC)
# MODIFY, ATTRIB, CLOSE_WRITE, MOVED_FROM/TO, CREATE, DELETE, DELETE_SELF, MOVE_SELF
if fd < 0 or libc.inotify_add_watch(fd, b".", 0xFCE) < 0:
    sys.exit(1)
events = {}
markers = {name: 0 for name in (b".agents", b".aws", b".codex", b".git")}
header = struct.Struct("iIII")
print("ready", flush=True)
for line in sys.stdin:
    names = [os.fsencode(name) for name in json.loads(line)]
    while True:
        try:
            data = os.read(fd, 65536)
        except BlockingIOError:
            break
        pos = 0
        while pos < len(data):
            wd, mask, cookie, length = header.unpack_from(data, pos)
            pos += header.size
            name = data[pos:pos + length].split(b"\0", 1)[0]
            pos += length
            # Overflow, unmount, ignored watch, root moved/deleted, unknown event.
            if wd < 0 or not name or mask & ~0x400003CE:
                sys.exit(1)
            flags = events.get(name, 0) | (2 if mask & 0x40000000 else 1)
            events[name] = flags
            if len(events) > 68:
                sys.exit(1)
            if name in markers:
                if markers[name] < 0:
                    continue
                if mask == 0x40000100 and markers[name] % 2 == 0:
                    markers[name] += 1
                elif mask == 0x40000200 and markers[name] % 2 == 1:
                    markers[name] += 1
                else:
                    markers[name] = -1
    count = markers[b".git"]
    matched = count > 0 and count % 2 == 0 and all(n == count for n in markers.values())
    print(json.dumps([
        [i for i, name in enumerate(names) if events.get(name, 0) & 1],
        sum(1 for name, flags in events.items() if name not in names and flags & 1),
        sum(1 for flags in events.values() if flags & 2),
        count // 2 if matched else 0,
    ]), flush=True)
