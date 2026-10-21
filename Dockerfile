FROM node:24-bookworm-slim

ARG DEV_UID=1000
ARG DEV_GID=1000

# Forge uses HTTPS and its own Cloudflare tunnel; no Docker socket is needed.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global @forge/cli@14.2.0 \
    && npm cache clean --force

# Match a Linux developer's ownership without running development as root.
RUN test "$DEV_UID" -gt 0 && test "$DEV_GID" -gt 0 \
    && if ! getent group "$DEV_GID" >/dev/null; then groupmod -g "$DEV_GID" node; fi \
    && usermod -u "$DEV_UID" -g "$DEV_GID" node \
    && mkdir -p /workspace/node_modules /workspace/frontend/node_modules \
    && chown -R "$DEV_UID:$DEV_GID" /home/node /workspace

COPY docker/start-dev.mjs docker/dependencies.mjs /usr/local/lib/forge-dev/

USER node
ENV HOME=/home/node
WORKDIR /workspace

# Set this for the container user, so the first tunnel does not prompt.
RUN forge settings set usage-analytics false

EXPOSE 5173
CMD ["node", "/usr/local/lib/forge-dev/start-dev.mjs"]
