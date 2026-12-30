# The new site on top of the base image (Node, OrcaSlicer and the packages). Built on the PC by
# swap.ps1: it only unpacks a few files, so it needs next to no memory.
FROM coastline-prints-app:base
USER root
# Packages that have changed since the base was made (none: both files are empty).
COPY changed.txt /tmp/changed.txt
RUN tr -d '\r' < /tmp/changed.txt | sed -n 's|^node_modules/|/app/node_modules/|p' | xargs -r rm -rf
ADD modules.tar.gz /app/
RUN rm -rf /tmp/changed.txt /app/modules.tar.gz /app/.next /app/src /app/tests /app/prisma /app/public /app/scripts /app/config
ADD --chown=node:node app.tar.gz /app/
RUN cp -r /app/slicer/presets/. /opt/orca-presets/
USER node
