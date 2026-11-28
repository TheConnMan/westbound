// Pages front for the custom domain. Static files come from the built client; the API and live game sockets go to
// the westbound Worker through a service binding, since that Worker owns the Durable Objects. The original request,
// including its Origin and client IP headers, is forwarded unchanged.
export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/') || pathname.startsWith('/ws/')) return env.API.fetch(request);
    return env.ASSETS.fetch(request);
  },
};
