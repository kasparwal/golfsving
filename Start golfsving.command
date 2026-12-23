#!/bin/zsh
# Dobbeltklikk for å starte. Lukk vinduet for å stoppe.
cd "${0:A:h}" || exit 1
port=8321
while nc -z 127.0.0.1 $port 2>/dev/null; do port=$((port + 1)); done
(sleep 1; open "http://127.0.0.1:$port/") &
exec /usr/bin/python3 -m http.server $port --bind 127.0.0.1
