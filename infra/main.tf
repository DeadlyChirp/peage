terraform {
  required_version = ">= 1.9"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
  }
}

# The API token comes from CLOUDFLARE_API_TOKEN, never from a file of this repository.
provider "cloudflare" {}

# `pnpm build && npx wrangler deploy --dry-run --outdir dist-worker` makes the bundle this resource sends.
resource "cloudflare_workers_script" "peage" {
  account_id         = var.account_id
  script_name        = var.name
  main_module        = "index.js"
  content_file       = var.bundle
  content_sha256     = filesha256(var.bundle)
  compatibility_date = "2026-12-01"

  assets = {
    directory = var.pages
    config    = { run_worker_first = ["/api/*", "/mcp/*"] }
  }

  bindings = [
    { name = "ASSETS", type = "assets" },
    { name = "SANDBOX", type = "durable_object_namespace", class_name = "SandboxObject" },
    { name = "BOOTH", type = "durable_object_namespace", class_name = "BoothObject" },
    { name = "PER_IP", type = "ratelimit", namespace_id = "8842", simple = { limit = 120, period = 60 } },
    { name = "SANDBOXES_PER_DAY", type = "json", json = jsonencode(var.sandboxes_per_day) },
    { name = "SANDBOXES_PER_VISITOR_HOUR", type = "json", json = jsonencode(var.sandboxes_per_visitor_hour) },
  ]

  migrations = {
    new_tag            = "v1"
    new_sqlite_classes = ["SandboxObject", "BoothObject"]
  }

  observability = { enabled = true }
}

# Only with a domain of your own: the address, and a limit that stops a flood before it reaches the Worker.
resource "cloudflare_workers_route" "peage" {
  count   = var.zone_id == null ? 0 : 1
  zone_id = var.zone_id
  pattern = "${var.hostname}/*"
  script  = cloudflare_workers_script.peage.script_name
}

resource "cloudflare_ruleset" "flood" {
  count   = var.zone_id == null ? 0 : 1
  zone_id = var.zone_id
  name    = "peage: one address, too many requests"
  kind    = "zone"
  phase   = "http_ratelimit"

  rules = [{
    description = "More than 40 requests in 10 seconds"
    expression  = "(http.host eq \"${var.hostname}\")"
    action      = "block"
    ratelimit = {
      characteristics     = ["ip.src", "cf.colo.id"]
      period              = 10
      requests_per_period = 40
      mitigation_timeout  = 10
    }
  }]
}
