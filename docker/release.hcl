# The three images of a release, built at the same time. From the repo root:
#
#   RELEASE=$(git rev-parse --short=9 HEAD) docker buildx bake -f docker/release.hcl

# The registry's address. Building needs no registry; it only becomes part of the images' names.
variable "REGISTRY" {
  default = "local"
}
# The version, as the first nine characters of its commit.
variable "RELEASE" {
  default = "dev"
}

group "default" {
  targets = ["server", "mcp-server", "email-gateway"]
}

target "server" {
  dockerfile = "docker/Dockerfile"
  target     = "server"
  args       = { RELEASE = RELEASE }
  tags       = ["${REGISTRY}/accounter-server:${RELEASE}"]
  platforms  = ["linux/amd64"]
}

target "mcp-server" {
  dockerfile = "docker/Dockerfile"
  target     = "mcp-server"
  tags       = ["${REGISTRY}/accounter-mcp-server:${RELEASE}"]
  platforms  = ["linux/amd64"]
}

# Not part of a release yet. `docker buildx bake -f docker/release.hcl page-pictures` builds it.
target "page-pictures" {
  dockerfile = "docker/Dockerfile"
  target     = "page-pictures"
  tags       = ["${REGISTRY}/accounter-page-pictures:${RELEASE}"]
  platforms  = ["linux/amd64"]
}

target "email-gateway" {
  dockerfile = "packages/email-ingestion-gateway/Dockerfile"
  tags       = ["${REGISTRY}/accounter-email-gateway:${RELEASE}"]
  platforms  = ["linux/amd64"]
}
