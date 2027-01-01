/**
 * Utilitários de cibersegurança e mitigação de DoS sem dependências externas
 * para o servidor Express alternativo do Rhescala.
 */

function applySecurityHeaders(_req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
}

function resolveClientIp(req) {
    const forwarded = req && req.headers && req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
        return forwarded.split(',')[0].trim();
    }
    return (req && (req.ip || (req.socket && req.socket.remoteAddress))) || 'unknown';
}

function createRateLimiter(options = {}) {
    const windowMs = options.windowMs || 60 * 1000;
    const max = options.max || 120;
    const maxTrackedIps = options.maxTrackedIps || 5000;
    const hits = new Map();

    return function rateLimiterMiddleware(req, res, next) {
        const now = Date.now();
        const ip = resolveClientIp(req);

        // Limpeza oportunista contra vazamento de memória em ataques com IPs distribuídos
        if (hits.size >= maxTrackedIps) {
            for (const [trackedIp, entry] of hits.entries()) {
                if (now >= entry.resetAt) hits.delete(trackedIp);
            }
            if (hits.size >= maxTrackedIps) {
                const oldestKey = hits.keys().next().value;
                if (oldestKey !== undefined) hits.delete(oldestKey);
            }
        }

        let entry = hits.get(ip);
        if (!entry || now >= entry.resetAt) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(ip, entry);
        }

        entry.count += 1;
        if (entry.count > max) {
            const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
            res.setHeader('Retry-After', String(retryAfterSec));
            return res.status(429).json({
                error: 'Muitas requisições deste endereço IP. Tente novamente em instantes.',
                code: 'RATE_LIMITED',
                retryAfterSec,
            });
        }

        return next();
    };
}

function setBoundedMemoryEntry(store, key, value, maxKeys = 50) {
    if (!Object.prototype.hasOwnProperty.call(store, key)) {
        const existingKeys = Object.keys(store);
        while (existingKeys.length >= maxKeys) {
            const oldest = existingKeys.shift();
            if (oldest !== undefined) delete store[oldest];
        }
    }
    store[key] = value;
}

module.exports = {
    applySecurityHeaders,
    createRateLimiter,
    setBoundedMemoryEntry,
};
