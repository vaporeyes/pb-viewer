FROM golang:1.22-alpine AS builder

WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /pb-viewer ./cmd/server

FROM scratch
COPY --from=builder /pb-viewer /pb-viewer
COPY static/ /static/
ENTRYPOINT ["/pb-viewer", "--static", "/static"]
