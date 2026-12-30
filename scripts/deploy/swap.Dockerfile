# The new site on top of the base image (Node, OrcaSlicer and the packages). Built on the PC by
# swap.ps1: it only unpacks files, so it needs next to no memory.
FROM coastline-prints-app:base
USER root
# Packages, when they've changed since the base was made (an empty file when they haven't).
ADD modules.tar.gz /app/new/
RUN if [ -d /app/new/node_modules ]; then rm -rf /app/node_modules && mv /app/new/node_modules /app/node_modules; fi; \
    rm -rf /app/new /app/.next /app/src /app/tests /app/prisma /app/public /app/scripts /app/config
ADD --chown=node:node app.tar.gz /app/
RUN cp -r /app/slicer/presets/. /opt/orca-presets/
USER node
