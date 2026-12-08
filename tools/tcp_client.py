"""
CampusQueue - interactive TCP test client
=========================================

Talk to the Python queue server directly, the same way the C# backend does.
Useful for showing the protocol in a viva and for tests TC-15 and TC-16.

    python tools/tcp_client.py                 (connects to 127.0.0.1:5050)
    python tools/tcp_client.py 127.0.0.1 5050

Then type commands, for example:
    PING
    GET_TOKEN|FEE|S-9001
    GET_QUEUE|FEE
    CALL_NEXT|FEE
    HELLO                      (invalid command -> ERROR reply, server keeps running)
Type "quit" to close the connection.
"""

import socket
import sys


def main():
    host = sys.argv[1] if len(sys.argv) > 1 else "127.0.0.1"
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 5050

    with socket.create_connection((host, port), timeout=5) as sock:
        local = sock.getsockname()
        print(f"Connected from {local[0]}:{local[1]} to {host}:{port} over TCP.")
        print("Type a command and press Enter. Type quit to exit.\n")
        buffer = b""
        while True:
            try:
                line = input("send> ").strip()
            except (EOFError, KeyboardInterrupt):
                break
            if line.lower() in ("quit", "exit"):
                break
            if not line:
                continue
            sock.sendall((line + "\n").encode("utf-8"))      # newline = end of message
            while b"\n" not in buffer:                        # read until one full line arrives
                chunk = sock.recv(4096)
                if not chunk:
                    print("Server closed the connection.")
                    return
                buffer += chunk
            reply, buffer = buffer.split(b"\n", 1)
            print("recv<", reply.decode("utf-8"))
    print("Connection closed.")


if __name__ == "__main__":
    main()
