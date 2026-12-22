# The shared base of doors

A Cloudflare Worker (free plan) that keeps the entrances and barriers people add in the app.

1. Cloudflare → Storage & Databases → KV → Create: `porih`.
2. Workers & Pages → Create → Worker, name `porih-base` → Deploy → Edit code → paste `worker.js` → Deploy.
3. The worker → Settings → Bindings → Add → KV namespace: variable `BASE`, namespace `porih` → Deploy.

`https://porih-base.<account>.workers.dev/` answers `{"ok":true,"app":"porih"}`. Until the worker is up, the app keeps
added doors on the phone and sends them later. Door codes and notes never leave the phone.
