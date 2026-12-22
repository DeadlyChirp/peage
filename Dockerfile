# The gateway on Node, in front of any MCP server. Node 24 runs the TypeScript sources as they are,
# so there is nothing to compile for the server: the build stage only makes the approval page.
FROM node:24-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && mkdir /data

FROM gcr.io/distroless/nodejs24-debian12:nonroot
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8840 PEAGE_DB=/data/peage.db PEAGE_POLICY=/app/node/policy.txt
COPY --from=build /app/package.json ./
COPY --from=build /app/src ./src
COPY --from=build /app/node ./node
COPY --from=build /app/dist ./dist
COPY --from=build --chown=nonroot:nonroot /data /data
VOLUME /data
EXPOSE 8840
HEALTHCHECK --interval=30s --timeout=3s CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node/server.ts"]
