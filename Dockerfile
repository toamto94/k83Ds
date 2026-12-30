# BuildKit fills this in. The classic builder needs it as a build argument, see the Makefile.
ARG BUILDPLATFORM
FROM --platform=$BUILDPLATFORM node:22-alpine AS web
WORKDIR /src
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS server
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /k83ds .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /k83ds /app/k83ds
COPY --from=web /src/dist /app/web
EXPOSE 8080
ENTRYPOINT ["/app/k83ds"]
