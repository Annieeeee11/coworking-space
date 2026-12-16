# Coworking space hub for a cloud host (Render, Fly, Railway…).
# Runs without local AO (--no-local); agents arrive from reporters.
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /coworking-space .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && adduser -D -h /data app
COPY --from=build /coworking-space /usr/local/bin/coworking-space
USER app
WORKDIR /data
ENV HOME=/data NO_LOCAL=1 PUBLIC=1
EXPOSE 8040
CMD ["coworking-space", "--name", "office"]
