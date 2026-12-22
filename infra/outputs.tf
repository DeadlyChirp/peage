output "script" {
  description = "Name of the deployed Worker."
  value       = cloudflare_workers_script.peage.script_name
}
