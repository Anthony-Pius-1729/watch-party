const ttl = 4 * 60 * 60;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/turn-credentials') return new Response(null, {status: 404});

    const origin = request.headers.get('Origin');
    const localPreview = ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    if (origin !== env.SITE_ORIGIN && !localPreview) return new Response(null, {status: 403});

    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST',
      'Vary': 'Origin',
      'Cache-Control': 'no-store'
    };
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers});
    if (request.method !== 'POST') return new Response(null, {status: 405, headers: {...headers, Allow: 'POST, OPTIONS'}});
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return new Response(null, {status: 503, headers});

    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    const {success} = await env.ISSUANCE_LIMIT.limit({key: 'watch-party:' + ip});
    if (!success) return new Response(null, {status: 429, headers: {...headers, 'Retry-After': '60'}});

    try {
      const endpoint = 'https://rtc.live.cloudflare.com/v1/turn/keys/'
        + encodeURIComponent(env.TURN_KEY_ID) + '/credentials/generate-ice-servers';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'Content-Type': 'application/json'},
        body: JSON.stringify({ttl}),
        signal: AbortSignal.timeout(6000)
      });
      if (response.ok) {
        const {iceServers} = await response.json();
        if (Array.isArray(iceServers) && iceServers.some(s => s.username && s.credential
            && [s.urls].flat().some(url => /^turns?:/.test(url)))) {
          return Response.json({iceServers, ttl}, {headers});
        }
      }
    } catch {
      // Upstream responses may contain credentials. Only expose the failure status.
    }
    return new Response(null, {status: 502, headers});
  }
};
