/**
 * Minimal fixed-window limiter for a single free-tier instance. For multi-
 * instance deployments put a shared limiter (Redis/Upstash) in front instead.
 */
export function rateLimit({ windowMs = 60_000, max = 30, name = 'requests' } = {}) {
  const hits = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.reset <= now) hits.delete(key);
  }, windowMs).unref();

  const middleware = (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(remaining));
    res.set('RateLimit-Reset', String(Math.ceil((entry.reset - now) / 1000)));
    if (entry.count > max) {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: `Too many ${name}. Retry in ${Math.ceil((entry.reset - now) / 1000)}s.`,
        },
      });
      return;
    }
    next();
  };
  middleware.stop = () => clearInterval(cleanup);
  return middleware;
}
