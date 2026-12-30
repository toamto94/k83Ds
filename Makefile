# The kind cluster to install into. By default the first one that kind knows.
CLUSTER ?= $(shell kind get clusters 2>/dev/null | head -n 1)
# Namespaces in which players may act, such as ACT=shop,data. None by default.
ACT ?=
IMAGE := ghcr.io/toamto94/k83ds
TAG := dev-$(shell date +%s)
# Docker without the buildx plugin falls back to its classic builder, which
# knows neither --provenance nor the platform variables of BuildKit.
ifeq ($(shell docker buildx version >/dev/null 2>&1 && echo yes),yes)
BUILD := docker build --provenance=false
else
BUILD = DOCKER_BUILDKIT=0 docker build --build-arg BUILDPLATFORM=$(shell docker version --format '{{.Server.Os}}/{{.Server.Arch}}')
endif

.PHONY: help kind open uninstall test

help:
	@echo "make kind       build the game and install it into a local kind cluster (CLUSTER=name, ACT=namespaces to act in)"
	@echo "make open       make the installed game available at http://localhost:8083"
	@echo "make uninstall  remove the game from the cluster"
	@echo "make test       run all tests"

kind:
	@test -n "$(CLUSTER)" || { echo "No kind cluster found. Create one with: kind create cluster"; exit 1; }
	$(BUILD) -t $(IMAGE):$(TAG) .
	kind load docker-image $(IMAGE):$(TAG) --name $(CLUSTER)
	helm upgrade --install k83ds charts/k83ds --kube-context kind-$(CLUSTER) --namespace k83ds --create-namespace \
	  --set image.tag=$(TAG) --set clusterName=$(CLUSTER) $(if $(ACT),--set "actions.namespaces={$(ACT)}") --wait --timeout 2m
	@echo "Now run: make open"

open:
	@echo "Open http://localhost:8083 (stop with Ctrl+C)"
	kubectl --context kind-$(CLUSTER) --namespace k83ds port-forward service/k83ds 8083:80

uninstall:
	helm uninstall k83ds --kube-context kind-$(CLUSTER) --namespace k83ds

test:
	cd server && go vet ./... && go test ./...
	cd web && npm ci --no-audit --no-fund && npm test && npm run build
	helm lint charts/k83ds
