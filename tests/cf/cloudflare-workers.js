// Test-Ersatz für das Cloudflare-Laufzeitmodul „cloudflare:workers“
export class DurableObject {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
}
