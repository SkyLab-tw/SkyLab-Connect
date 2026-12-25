#!/bin/sh
set -e
if ! getent group skylab-connect >/dev/null; then
  groupadd --system skylab-connect
fi
if ! getent passwd skylab-connect >/dev/null; then
  useradd --system --gid skylab-connect --home-dir /var/lib/skylab-connect \
    --no-create-home --shell /usr/sbin/nologin skylab-connect
fi
