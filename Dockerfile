# Coworking space hub for a cloud host (Render, Fly, Railway…).
# Builds the Next.js front end, embeds it in the Go server, ships one binary.
# Runs without local AO (--no-local); agents arrive from reporters.

FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4 AS web
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter web
COPY apps/web apps/web
RUN pnpm --filter web build

FROM golang:1.26-alpine@sha256:d34389256c71ba781b9caf896befc399bc5327885fe91de8d3edf449a6c04b2c AS server
WORKDIR /src
COPY apps/server/go.mod apps/server/go.sum ./
RUN go mod download
COPY apps/server .
COPY --from=web /repo/apps/web/out ./web/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /coworking-space .

FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
RUN apk add --no-cache ca-certificates && adduser -D -h /data app
COPY --from=server /coworking-space /usr/local/bin/coworking-space
USER app
WORKDIR /data
ENV HOME=/data NO_LOCAL=1 PUBLIC=1
EXPOSE 8040
CMD ["coworking-space", "--name", "office"]
