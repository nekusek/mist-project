# Only the output is copied to the server. Keep the kernel cached across UI changes.
FROM debian:13-slim AS boot
RUN apt-get -o Acquire::Retries=3 update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates curl git build-essential bc bison flex libelf-dev libssl-dev liblzma-dev binutils-dev \
    cpio zstd jq kmod xz-utils isolinux perl
WORKDIR /src
ARG JOBS=4
COPY client/ipxe/ client/ipxe/
RUN bash client/ipxe/build-ipxe.sh
COPY client/kernel/ client/kernel/
RUN bash client/kernel/build-kernel.sh

FROM node:22-bookworm-slim AS web
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund --loglevel=http
COPY web/ ./
RUN npm run build

FROM golang:1.26-bookworm AS server
WORKDIR /src
ENV GOTOOLCHAIN=go1.26.12 CGO_ENABLED=0
COPY go.mod go.sum ./
RUN go mod download -x && go mod verify
COPY cmd/ cmd/
COPY internal/ internal/
COPY web/embed.go web/
COPY --from=web /src/web/dist/ web/dist/
RUN go build -v -trimpath -ldflags="-s -w" -o /mist-server-linux-amd64 ./cmd/mist

FROM scratch
COPY --from=boot /src/client/out/ /out/
COPY --from=server /mist-server-linux-amd64 /out/tftp/
