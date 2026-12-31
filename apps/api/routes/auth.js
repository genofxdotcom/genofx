const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const authController = require('../controllers/authController');
const authMiddleware = require('../middleware/authMiddleware');

const googleAuthLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many Google auth attempts. Please wait and retry.' },
});

const googleAuthUrlLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many Google auth URL requests. Please wait and retry.' },
});

router.post('/register', authController.registerUser);
router.post('/login', authController.loginUser);
router.post('/logout', authController.logout);
router.post('/login/2fa', authController.verifyLogin2FA);
router.get('/google/url', googleAuthUrlLimiter, authController.getGoogleAuthUrl);
router.get('/google/callback', authController.googleCallbackRedirect);
router.post('/refresh', authController.refreshSession);
router.post('/google', googleAuthLimiter, authController.googleAuth);

router.post('/forgot', authController.forgotPassword);
router.post('/verify/start', authController.startEmailVerification);
router.post('/verify/code', authController.verifyEmailToken);
router.post('/resend-code', authController.resendCode);
router.post('/reset/code', authController.resetPasswordWithCode);
router.get('/check-username', authController.checkUsername);
router.get('/check-email', authController.checkEmail);
router.post('/change-password', authMiddleware, authController.changePassword);
router.post('/set-password', authMiddleware, authController.setPassword);
router.post('/change-email', authMiddleware, authController.changeEmail);
router.post('/verify-email-change', authMiddleware, authController.verifyEmailChange);
router.post('/delete-account', authMiddleware, authController.deleteAccount);

// 2FA Routes
router.post('/2fa/setup', authMiddleware, authController.setup2FA);
router.post('/2fa/verify', authMiddleware, authController.verify2FA);
router.post('/2fa/disable', authMiddleware, authController.disable2FA);
router.get('/2fa/backup-codes', authMiddleware, authController.get2FABackupCodesSummary);
router.post('/2fa/backup-codes/regenerate', authMiddleware, authController.regenerate2FABackupCodes);

// Session Routes
router.get('/sessions', authMiddleware, authController.getSessions);
router.post('/sessions/revoke', authMiddleware, authController.revokeSession);

// ── Test-only: issue a TEST: token (only active when SKIP_TURNSTILE=true) ──────
router.get('/test-token', (req, res) => {
  if (process.env.SKIP_TURNSTILE !== 'true') {
    return res.status(403).json({ message: 'Test token only available in test mode' });
  }
  const email = req.query.email || 'auto_endpoint_test@genofx-test.dev';
  return res.json({ token: `TEST:${email}`, email });
});

module.exports = router;
