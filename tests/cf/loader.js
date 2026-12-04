// Node-Loader: leitet „cloudflare:workers“ im Test auf den Ersatz um
export async function resolve(specifier, context, next) {
  if (specifier === 'cloudflare:workers') return { url: new URL('./cloudflare-workers.js', import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
