FROM node@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /srv/lad
RUN mkdir -p /data/lad && chown 10001:10001 /data/lad && chmod 700 /data/lad
ENV LAD_CONTAINER=1 LAD_DATA_DIR=/data/lad LAD_ORIGIN=http://127.0.0.1:8790
COPY package.json db.mjs server.mjs logger.mjs security.mjs health.mjs users.mjs ./
COPY app/ ./app/
USER 10001:10001
EXPOSE 8790
HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=3 CMD ["node", "health.mjs"]
CMD ["node", "server.mjs"]
