variable "account_id" {
  type        = string
  description = "Cloudflare account that owns the Worker."
}

variable "name" {
  type        = string
  default     = "peage"
  description = "Name of the Worker."
}

variable "bundle" {
  type        = string
  default     = "../dist-worker/index.js"
  description = "The bundled Worker, made by wrangler deploy --dry-run --outdir dist-worker."
}

variable "pages" {
  type        = string
  default     = "../dist"
  description = "The built page, made by pnpm build."
}

variable "sandboxes_per_day" {
  type        = number
  default     = 600
  description = "Sandboxes opened per day for all visitors. One visit writes about 60 rows, the free plan allows 100,000 a day."

  validation {
    condition     = var.sandboxes_per_day > 0 && var.sandboxes_per_day <= 1200
    error_message = "Above 1,200 a day, the written rows of the free plan could run out."
  }
}

variable "sandboxes_per_visitor_hour" {
  type        = number
  default     = 60
  description = "Sandboxes one address may open in an hour. An office shares one address, so this is not a limit per person."
}

variable "zone_id" {
  type        = string
  default     = null
  description = "Zone of your own domain. Without it, no route and no flood rule are created."
}

variable "hostname" {
  type        = string
  default     = null
  description = "Host name inside the zone, for example peage.example.org."

  validation {
    condition     = var.zone_id == null || var.hostname != null
    error_message = "hostname is needed when zone_id is set."
  }
}
