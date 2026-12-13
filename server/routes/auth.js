import express from 'express';
import { badRequest, HttpError } from '../lib/errors.js';
import { getDb } from '../lib/db.js';
import {
  exchangeGoogleCode,
  googleAuthorizeUrl,
  loginWithGoogleProfile,
  publicAuthUser,
  verifyGoogleIdToken,
  verifySessionToken,
} from '../lib/auth.js';

/**
 * Google login/signup under /api/auth.
 *
 *   GET  /config          → { google: { enabled, clientId } } for the UI
 *   POST /google          → { idToken }  (Google Identity Services, web)
 *   POST /google/code     → { code, redirectUri }  (OAuth code exchange)
 *   GET  /google/url      → authorization URL for the APK system-browser flow
 *   GET  /callback        → OAuth redirect target; logs in and deep-links the
 *                           session back into the app (artrawstudio://auth)
 *                           or, on web, to /?auth_token=…
 *   GET  /me              → current user from the Bearer session token
 *   POST /logout          → stateless logout acknowledgement
 */
export function authRouter(config) {
  const router = express.Router();
  const googleEnabled = Boolean(config.auth?.googleClientId);

  const sessionUser = async (req) => {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in required.');
    const claims = verifySessionToken(config, token);
    if (!claims) throw new HttpError(401, 'UNAUTHORIZED', 'This session has expired. Please sign in again.');
    const user = await getDb(config).user.findUnique({ where: { id: Number(claims.sub) } });
    if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'This account no longer exists.');
    return user;
  };

  router.get('/config', (_req, res) => {
    res.json({
      google: {
        enabled: googleEnabled,
        clientId: config.auth.googleClientId || null,
      },
    });
  });

  router.post('/google', async (req, res) => {
    const { idToken, credential } = req.body || {};
    const profile = await verifyGoogleIdToken(config, idToken || credential);
    const result = await loginWithGoogleProfile(config, profile);
    res.json(result);
  });

  router.post('/google/code', async (req, res) => {
    const { code, redirectUri } = req.body || {};
    const tokens = await exchangeGoogleCode(config, { code, redirectUri });
    const profile = await verifyGoogleIdToken(config, tokens.id_token);
    const result = await loginWithGoogleProfile(config, profile);
    res.json(result);
  });

  router.get('/google/url', (req, res) => {
    const redirectUri = `${config.publicBaseUrl || `${req.protocol}://${req.get('host')}`}/api/auth/callback`;
    const state = String(req.query.state || '');
    res.json({ url: googleAuthorizeUrl(config, { redirectUri, state: state || undefined }), redirectUri });
  });

  router.get('/callback', async (req, res, next) => {
    try {
      const { code, state, error } = req.query || {};
      const isNative = String(state || '').startsWith('native:');
      const nativeState = isNative ? String(state).slice('native:'.length) : '';
      const redirectUri = `${config.publicBaseUrl || `${req.protocol}://${req.get('host')}`}/api/auth/callback`;
      if (error || !code) throw badRequest('Google sign-in was cancelled or failed.');
      const tokens = await exchangeGoogleCode(config, { code, redirectUri });
      const profile = await verifyGoogleIdToken(config, tokens.id_token);
      const { token } = await loginWithGoogleProfile(config, profile);
      if (isNative) {
        // Hand the session back to the installed app (registered intent
        // filter for the artrawstudio:// scheme in AndroidManifest).
        const deep = new URL('artrawstudio://auth');
        deep.searchParams.set('token', token);
        if (nativeState) deep.searchParams.set('state', nativeState);
        return res.redirect(deep.toString());
      }
      return res.redirect(`/?auth_token=${encodeURIComponent(token)}`);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', async (req, res) => {
    res.json({ user: publicAuthUser(await sessionUser(req)) });
  });

  router.post('/logout', (_req, res) => {
    res.json({ ok: true });
  });

  return router;
}
