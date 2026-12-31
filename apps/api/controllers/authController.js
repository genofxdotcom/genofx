const localAuthService = require('../services/localAuthService');
const userService = require('../services/userService');
const { verifyTurnstile } = require('../utils/turnstile');
const emailService = require('../services/emailService');

const getClientMeta = (req) => ({
  userAgent: req.headers['user-agent'] || null,
  ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
});

const getApiBaseUrl = () => {
  if (process.env.API_BASE) return process.env.API_BASE.replace(/\/+$/, '');
  if (process.env.API_DOMAIN) return process.env.API_DOMAIN.replace(/\/+$/, '');
  if ((process.env.FRONTEND_URL || '').includes('dash.genofx.com')) return 'https://api.genofx.com';
  if (process.env.NODE_ENV === 'production') return 'https://api.genofx.com';
  return 'http://localhost:5000';
};

const getFrontendCallbackUrl = () => {
  if (process.env.APP_URL) return `${process.env.APP_URL.replace(/\/+$/, '')}/auth/callback`;
  if (process.env.FRONTEND_URL) return `${process.env.FRONTEND_URL.replace(/\/+$/, '')}/auth/callback`;
  if (process.env.NODE_ENV === 'production') return 'https://dash.genofx.com/auth/callback';
  return 'http://localhost:8080/auth/callback';
};

const getGoogleRedirectUri = () => {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI.replace(/\/+$/, '');
  return `${getApiBaseUrl()}/api/auth/google/callback`;
};

const tokenResponse = (payload, res) => {
  // Set cross-subdomain cookie for ads.genofx.com and other subdomains
  if (res && payload.token) {
    try {
      res.cookie('genofx_token', payload.token, {
        domain: '.genofx.com',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        httpOnly: false, // JS-readable for cross-subdomain auth
        sameSite: 'lax',
        maxAge: 30 * 24 * 3600000, // 30 days
      });
    } catch (_) {}
  }
  return {
    token: payload.token,
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken,
    sessionId: payload.sessionId,
    username: payload.user?.username,
    email: payload.user?.email,
    user: {
      ...localAuthService.normalizeUser(payload.user),
      sessionId: payload.sessionId,
    },
  };
};

exports.registerUser = async (req, res) => {
  try {
    const { email, password, username, turnstileToken } = req.body;

    let turnstileOk = true;
    try {
      turnstileOk = await verifyTurnstile(turnstileToken);
    } catch (_) {
      turnstileOk = true;
    }

    if (!turnstileOk) {
      return res.status(400).json({ message: 'Security verification failed. Please try again.' });
    }

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const result = await localAuthService.createUserWithPassword({ email, password, username });

    if (result.exists) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    // Send verification email
    if (result.verificationCode) {
      const verifyUrl = `${process.env.APP_URL || 'https://dash.genofx.com'}/auth/verify?email=${encodeURIComponent(email)}&code=${result.verificationCode}`;
      emailService.send('verification', { to: email, name: username || email.split('@')[0], verifyUrl }).catch(() => {});
    }

    // Newsletter: only when the person ticked the box at signup (opt-in)
    if (req.body.newsletter === true) {
      require('../services/newsletterService').recordConsent(email, 'signup').catch((e) => console.error('[Auth] newsletter consent not saved', e.message));
    }

    return res.status(201).json({
      message: 'Registration successful. Please verify your email with the code sent to your inbox.',
      requiresVerification: true,
      verificationHint: process.env.NODE_ENV !== 'production' ? `DEV_CODE:${result.verificationCode}` : undefined,
    });
  } catch (error) {
    console.error('[Auth] registerUser error:', error);
    return res.status(500).json({ message: 'Registration failed' });
  }
};

exports.loginUser = async (req, res) => {
  try {
    const { email, password, turnstileToken } = req.body;

    let turnstileOk = true;
    try {
      turnstileOk = await verifyTurnstile(turnstileToken);
    } catch (_) {
      turnstileOk = true;
    }

    if (!turnstileOk) {
      return res.status(400).json({ message: 'Security verification failed. Please try again.' });
    }

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const result = await localAuthService.loginWithPassword({
      email,
      password,
      ...getClientMeta(req),
    });

    if (!result.ok && result.reason === 'unverified') {
      return res.status(403).json({
        message: 'Please verify your email before logging in.',
        unverified: true,
      });
    }

    if (!result.ok) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (result.requires2FA) {
      const challenge = await localAuthService.createLogin2FAChallenge({
        userSub: result.user.cognito_username,
        ...getClientMeta(req),
      });

      return res.json({
        challengeName: 'SOFTWARE_TOKEN_MFA',
        session: challenge.session,
        message: 'Two-factor code required.',
      });
    }

    return res.json(tokenResponse(result, res));
  } catch (error) {
    console.error('[Auth] loginUser error:', error);
    return res.status(500).json({ message: 'Login failed' });
  }
};

exports.verifyLogin2FA = async (req, res) => {
  try {
    const { email, session, code } = req.body || {};
    if (!session || !code) {
      return res.status(400).json({ message: 'Session and 2FA code are required.' });
    }

    const result = await localAuthService.verifyLogin2FAChallenge({
      email,
      session,
      code,
      ...getClientMeta(req),
    });

    if (!result.ok) {
      if (result.reason === 'invalid_or_expired_challenge') {
        return res.status(400).json({ message: '2FA challenge expired. Please login again.' });
      }
      if (result.reason === 'too_many_attempts') {
        return res.status(429).json({ message: 'Too many invalid codes. Please login again.' });
      }
      if (result.reason === 'code_already_used') {
        return res.status(400).json({ message: 'Code already used. Please enter the latest code.' });
      }
      return res.status(401).json({ message: 'Invalid verification code.' });
    }

    if (result.usedBackupCode) {
      console.warn('[Auth] 2FA login used backup code', {
        email,
        remaining: result.backupCodesRemaining,
      });
    }

    return res.json(tokenResponse(result, res));
  } catch (error) {
    console.error('[Auth] verifyLogin2FA error:', error);
    return res.status(500).json({ message: '2FA verification failed.' });
  }
};

exports.refreshSession = async (req, res) => {
  try {
    const { refreshToken, sessionId, username } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ message: 'Refresh token is required' });
    }

    const result = await localAuthService.refreshSession({
      refreshToken,
      sessionId,
      username,
      ...getClientMeta(req),
    });

    if (!result.ok) {
      return res.status(401).json({ message: 'Session refresh failed' });
    }

    return res.json(tokenResponse(result, res));
  } catch (error) {
    console.error('[Auth] refreshSession error:', error);
    return res.status(500).json({ message: 'Refresh failed' });
  }
};

exports.logout = async (req, res) => {
  try {
    const sessionId = req.body?.sessionId || req.header('x-session-id');
    const tokenUser = req.user?.sub;

    let userSub = tokenUser;
    if (!userSub) {
      const authHeader = req.header('Authorization');
      const token = authHeader?.replace('Bearer ', '') || req.header('x-auth-token');
      if (token) {
        try {
          const payload = localAuthService.verifyAccessToken(token);
          userSub = payload.sub;
        } catch (_) {
          userSub = null;
        }
      }
    }

    if (userSub) {
      await localAuthService.logout({ userSub, sessionId });
    }

    return res.json({ message: 'Logged out successfully' });
  } catch (error) {
    console.error('[Auth] logout error:', error);
    return res.status(500).json({ message: 'Logout failed' });
  }
};

exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: 'Email is required' });

    const result = await localAuthService.sendPasswordResetCode(email);

    // Send password reset email
    if (result && result.code) {
      const resetUrl = `${process.env.APP_URL || 'https://dash.genofx.com'}/auth/reset?email=${encodeURIComponent(email)}&code=${result.code}`;
      emailService.send('password-reset', { to: email, name: result.user?.username || email.split('@')[0], resetUrl }).catch(() => {});
    }

    return res.json({
      message: 'If the account exists, a reset code has been generated.',
      resetHint: process.env.NODE_ENV !== 'production' && result ? `DEV_CODE:${result.code}` : undefined,
    });
  } catch (error) {
    console.error('[Auth] forgotPassword error:', error);
    return res.status(500).json({ message: 'Failed to send reset code' });
  }
};

exports.resetPasswordWithCode = async (req, res) => {
  try {
    const { email, code, password } = req.body;
    if (!email || !code || !password) {
      return res.status(400).json({ message: 'Email, code, and new password are required' });
    }

    const user = await localAuthService.resetPasswordWithCode({ email, code, password });
    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired reset code' });
    }

    return res.json({ message: 'Password reset successful' });
  } catch (error) {
    console.error('[Auth] resetPasswordWithCode error:', error);
    return res.status(500).json({ message: 'Password reset failed' });
  }
};

exports.startEmailVerification = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: 'Email is required' });

    const result = await localAuthService.resendVerificationCode(email);
    return res.json({
      message: 'Verification code sent if the account exists.',
      verificationHint: process.env.NODE_ENV !== 'production' && result ? `DEV_CODE:${result.code}` : undefined,
    });
  } catch (error) {
    console.error('[Auth] startEmailVerification error:', error);
    return res.status(500).json({ message: 'Failed to start verification' });
  }
};

exports.verifyEmailToken = async (req, res) => {
  try {
    const { email, code } = req.body;
    if (!email || !code) return res.status(400).json({ message: 'Email and code are required' });

    const user = await localAuthService.markEmailVerified({ email, code });
    if (!user) return res.status(400).json({ message: 'Invalid or expired verification code' });

    // Send welcome email after verification
    try {
      const { sendWelcome } = require('../services/emailNotificationService');
      sendWelcome(email, user.username || user.full_name || email.split('@')[0]).catch(() => {});
    } catch {}

    return res.json({ message: 'Email verified successfully' });
  } catch (error) {
    console.error('[Auth] verifyEmailToken error:', error);
    return res.status(500).json({ message: 'Email verification failed' });
  }
};

exports.resendCode = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: 'Email is required' });

    const result = await localAuthService.resendVerificationCode(email);

    return res.json({
      message: 'Verification code sent if the account exists.',
      verificationHint: process.env.NODE_ENV !== 'production' && result ? `DEV_CODE:${result.code}` : undefined,
    });
  } catch (error) {
    console.error('[Auth] resendCode error:', error);
    return res.status(500).json({ message: 'Failed to resend code' });
  }
};

exports.checkUsername = async (req, res) => {
  try {
    const username = String(req.query.username || '').trim();
    if (!username) return res.status(400).json({ message: 'username is required' });

    const existing = await userService.getUserByUsername(username);
    return res.json({ available: !existing });
  } catch (error) {
    console.error('[Auth] checkUsername error:', error);
    return res.status(500).json({ message: 'Username check failed' });
  }
};

exports.checkEmail = async (req, res) => {
  try {
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ message: 'email is required' });

    const existing = await localAuthService.getUserByEmail(email);
    return res.json({ available: !existing });
  } catch (error) {
    console.error('[Auth] checkEmail error:', error);
    return res.status(500).json({ message: 'Email check failed' });
  }
};

exports.changePassword = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { oldPassword, newPassword } = req.body;

    if (!userSub || !newPassword) {
      return res.status(400).json({ message: 'Invalid request' });
    }

    const result = await localAuthService.changePassword({ userSub, oldPassword, newPassword });
    if (!result.ok && result.reason === 'invalid_password') {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    if (!result.ok) {
      return res.status(400).json({ message: 'Could not change password' });
    }

    return res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('[Auth] changePassword error:', error);
    return res.status(500).json({ message: 'Password change failed' });
  }
};

exports.setPassword = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { password } = req.body;

    if (!userSub || !password) {
      return res.status(400).json({ message: 'Password is required' });
    }

    await localAuthService.setPassword({ userSub, password });
    return res.json({ message: 'Password set successfully' });
  } catch (error) {
    console.error('[Auth] setPassword error:', error);
    return res.status(500).json({ message: 'Failed to set password' });
  }
};

exports.changeEmail = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { newEmail, password } = req.body;

    if (!userSub || !newEmail || !password) {
      return res.status(400).json({ message: 'New email and current password are required' });
    }

    const passwordCheck = await localAuthService.verifyUserPassword({ userSub, password });
    if (!passwordCheck.ok) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }

    const result = await localAuthService.changeEmail({ userSub, newEmail });
    if (!result?.ok) {
      if (result?.reason === 'email_taken') {
        return res.status(409).json({ message: 'This email is already in use' });
      }
      if (result?.reason === 'same_email') {
        return res.status(400).json({ message: 'New email must be different from current email' });
      }
      if (result?.reason === 'invalid_email') {
        return res.status(400).json({ message: 'Please provide a valid email address' });
      }
      return res.status(400).json({ message: 'Failed to start email change' });
    }

    return res.json({
      message: 'Email change initiated. Verify with the code sent to your new email.',
      verificationHint: process.env.NODE_ENV !== 'production' ? `DEV_CODE:${result.code}` : undefined,
    });
  } catch (error) {
    console.error('[Auth] changeEmail error:', error);
    return res.status(500).json({ message: 'Email change failed' });
  }
};

exports.verifyEmailChange = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { code } = req.body;

    if (!userSub || !code) {
      return res.status(400).json({ message: 'Verification code is required' });
    }

    const user = await localAuthService.verifyEmailChange({ userSub, code });
    if (!user) return res.status(400).json({ message: 'Invalid or expired verification code' });

    return res.json({ message: 'Email updated successfully', user: localAuthService.normalizeUser(user) });
  } catch (error) {
    console.error('[Auth] verifyEmailChange error:', error);
    return res.status(500).json({ message: 'Email verification failed' });
  }
};

exports.deleteAccount = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { password, confirmationText } = req.body || {};

    if (!userSub) return res.status(400).json({ message: 'Invalid user context' });

    if (!password) {
      return res.status(400).json({ message: 'Current password is required' });
    }

    if (String(confirmationText || '').trim().toUpperCase() !== 'DELETE') {
      return res.status(400).json({ message: 'Please type DELETE to confirm account deletion' });
    }

    const passwordCheck = await localAuthService.verifyUserPassword({ userSub, password });
    if (!passwordCheck.ok) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }

    await localAuthService.deleteAccount(userSub);
    return res.json({ message: 'Account deleted successfully' });
  } catch (error) {
    console.error('[Auth] deleteAccount error:', error);
    return res.status(500).json({ message: 'Failed to delete account' });
  }
};

exports.setup2FA = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { password } = req.body || {};

    if (!userSub || !password) {
      return res.status(400).json({ message: 'Password confirmation is required.' });
    }

    const passwordCheck = await localAuthService.verifyUserPassword({ userSub, password });
    if (!passwordCheck.ok) {
      return res.status(401).json({ message: 'Current password is incorrect.' });
    }

    const setup = await localAuthService.startTwoFactorSetup({ userSub });
    if (!setup.ok) {
      return res.status(400).json({ message: 'Failed to start 2FA setup.' });
    }

    return res.json({
      secretCode: setup.secretCode,
      otpAuthUrl: setup.otpauthUrl,
      message: '2FA setup started. Verify with your authenticator code to enable it.',
    });
  } catch (error) {
    console.error('[Auth] setup2FA error:', error);
    return res.status(500).json({ message: 'Failed to setup 2FA.' });
  }
};

exports.verify2FA = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { code } = req.body || {};

    if (!userSub || !code) {
      return res.status(400).json({ message: 'Verification code is required.' });
    }

    const result = await localAuthService.verifyTwoFactorSetup({ userSub, code });
    if (!result.ok) {
      if (result.reason === 'setup_not_started') {
        return res.status(400).json({ message: '2FA setup not started. Please start setup first.' });
      }
      return res.status(400).json({ message: 'Invalid verification code.' });
    }

    return res.json({
      message: '2FA enabled successfully.',
      backupCodes: result.backupCodes || [],
    });
  } catch (error) {
    console.error('[Auth] verify2FA error:', error);
    return res.status(500).json({ message: 'Failed to verify 2FA code.' });
  }
};

exports.disable2FA = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { password, code } = req.body || {};

    if (!userSub) {
      return res.status(400).json({ message: 'Invalid user context.' });
    }

    if (!password && !code) {
      return res.status(400).json({ message: 'Password or verification code is required to disable 2FA.' });
    }

    if (password) {
      const passwordCheck = await localAuthService.verifyUserPassword({ userSub, password });
      if (!passwordCheck.ok) {
        return res.status(401).json({ message: 'Current password is incorrect.' });
      }
    } else {
      const codeCheck = await localAuthService.verifyCurrentTwoFactorCode({
        userSub,
        code,
        allowBackupCodes: true,
      });

      if (!codeCheck.ok) {
        if (codeCheck.reason === 'code_already_used') {
          return res.status(400).json({ message: 'Code already used. Please enter the latest code.' });
        }
        return res.status(401).json({ message: 'Invalid verification code.' });
      }
    }

    await localAuthService.disableTwoFactor({ userSub });
    return res.json({ message: '2FA disabled successfully.' });
  } catch (error) {
    console.error('[Auth] disable2FA error:', error);
    return res.status(500).json({ message: 'Failed to disable 2FA.' });
  }
};

exports.get2FABackupCodesSummary = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    if (!userSub) {
      return res.status(400).json({ message: 'Invalid user context.' });
    }

    const summary = await localAuthService.getTwoFactorBackupCodesSummary({ userSub });
    if (!summary.ok) {
      return res.status(400).json({ message: 'Could not load backup code status.' });
    }

    return res.json({
      mfaEnabled: summary.mfaEnabled,
      backupCodesRemaining: summary.backupCodesRemaining,
    });
  } catch (error) {
    console.error('[Auth] get2FABackupCodesSummary error:', error);
    return res.status(500).json({ message: 'Failed to load backup code status.' });
  }
};

exports.regenerate2FABackupCodes = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { password, code } = req.body || {};

    if (!userSub) {
      return res.status(400).json({ message: 'Invalid user context.' });
    }

    if (!password && !code) {
      return res.status(400).json({ message: 'Password or verification code is required.' });
    }

    if (password) {
      const passwordCheck = await localAuthService.verifyUserPassword({ userSub, password });
      if (!passwordCheck.ok) {
        return res.status(401).json({ message: 'Current password is incorrect.' });
      }
    } else {
      const codeCheck = await localAuthService.verifyCurrentTwoFactorCode({
        userSub,
        code,
        allowBackupCodes: true,
      });

      if (!codeCheck.ok) {
        if (codeCheck.reason === 'code_already_used') {
          return res.status(400).json({ message: 'Code already used. Please enter the latest code.' });
        }
        return res.status(401).json({ message: 'Invalid verification code.' });
      }
    }

    const result = await localAuthService.regenerateTwoFactorBackupCodes({ userSub });
    if (!result.ok) {
      if (result.reason === '2fa_not_enabled') {
        return res.status(400).json({ message: '2FA must be enabled to regenerate backup codes.' });
      }
      return res.status(400).json({ message: 'Failed to regenerate backup codes.' });
    }

    return res.json({
      message: 'Backup codes regenerated successfully.',
      backupCodes: result.backupCodes || [],
    });
  } catch (error) {
    console.error('[Auth] regenerate2FABackupCodes error:', error);
    return res.status(500).json({ message: 'Failed to regenerate backup codes.' });
  }
};

exports.getSessions = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    if (!userSub) return res.status(400).json({ message: 'Invalid user context' });

    const sessions = await localAuthService.listSessions(userSub);
    return res.json({ sessions });
  } catch (error) {
    console.error('[Auth] getSessions error:', error);
    return res.status(500).json({ message: 'Failed to load sessions' });
  }
};

exports.revokeSession = async (req, res) => {
  try {
    const userSub = req.user?.sub;
    const { sessionId } = req.body;

    if (!userSub || !sessionId) {
      return res.status(400).json({ message: 'sessionId is required' });
    }

    const revoked = await localAuthService.revokeSession(userSub, sessionId);
    if (!revoked) return res.status(404).json({ message: 'Session not found' });

    return res.json({ message: 'Session revoked successfully' });
  } catch (error) {
    console.error('[Auth] revokeSession error:', error);
    return res.status(500).json({ message: 'Failed to revoke session' });
  }
};

exports.getGoogleAuthUrl = async (req, res) => {
  try {
    const invite = req.query.invite || '';
    const returnTo = req.query.returnTo || '';
    const encodedState = Buffer.from(JSON.stringify({ invite, returnTo }), 'utf8').toString('base64url');
    const callbackUrl = getGoogleRedirectUri();
    const url = localAuthService.buildGoogleAuthUrl({ redirectUri: callbackUrl, state: encodedState });
    return res.json({ url });
  } catch (error) {
    console.error('[Auth] getGoogleAuthUrl error:', error);
    return res.status(500).json({ message: 'Failed to generate Google auth URL' });
  }
};

exports.googleCallbackRedirect = async (req, res) => {
  try {
    const frontendCallback = getFrontendCallbackUrl();
    const code = req.query.code;
    const state = req.query.state;
    const error = req.query.error;

    const url = new URL(frontendCallback);
    if (code) url.searchParams.set('code', code);
    if (state) url.searchParams.set('state', state);
    if (error) url.searchParams.set('error', error);

    return res.redirect(url.toString());
  } catch (redirectError) {
    console.error('[Auth] googleCallbackRedirect error:', redirectError);
    return res.status(500).send('OAuth callback redirect failed');
  }
};

exports.googleAuth = async (req, res) => {
  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ message: 'Authorization code is required' });

    const callbackUrl = getGoogleRedirectUri();
    const result = await localAuthService.loginWithGoogleCode({
      code,
      redirectUri: callbackUrl,
      ...getClientMeta(req),
    });

    return res.json(tokenResponse(result, res));
  } catch (error) {
    const rawMessage = String(error?.message || error || 'Google authentication failed');
    console.error('[Auth] googleAuth error:', rawMessage);

    const lower = rawMessage.toLowerCase();

    if (lower.includes('google token exchange network error')) {
      return res.status(503).json({
        message: 'Google authentication service is temporarily unavailable. Please try again shortly.',
        code: 'GOOGLE_UPSTREAM_UNAVAILABLE',
      });
    }

    if (lower.includes('google token exchange failed')) {
      if (lower.includes('invalid_grant')) {
        return res.status(400).json({
          message: 'Google authorization code expired or already used. Please try again.',
          code: 'GOOGLE_CODE_INVALID',
        });
      }

      if (lower.includes('redirect_uri_mismatch') || lower.includes('unauthorized_client')) {
        return res.status(500).json({
          message: 'Google OAuth configuration error. Please contact support.',
          code: 'GOOGLE_OAUTH_CONFIG_ERROR',
        });
      }

      if (lower.includes('(500)') || lower.includes('(502)') || lower.includes('(503)') || lower.includes('(504)')) {
        return res.status(503).json({
          message: 'Google authentication service is temporarily unavailable. Please try again shortly.',
          code: 'GOOGLE_UPSTREAM_UNAVAILABLE',
        });
      }

      return res.status(401).json({
        message: 'Google authentication failed. Please try again.',
        code: 'GOOGLE_AUTH_FAILED',
      });
    }

    const dbUnavailable =
      lower.includes('password authentication failed') ||
      lower.includes('postgresql pool not configured') ||
      lower.includes('connection terminated unexpectedly') ||
      lower.includes('remaining connection slots are reserved') ||
      lower.includes('no pg_hba.conf entry') ||
      String(error?.code || '').toLowerCase() === '53300' ||
      String(error?.code || '').toLowerCase() === '57p03' ||
      String(error?.code || '').toLowerCase() === '08006' ||
      String(error?.code || '').toLowerCase() === '08001';

    if (dbUnavailable) {
      return res.status(503).json({
        message: 'Authentication service is temporarily unavailable. Please try again shortly.',
        code: 'AUTH_DB_UNAVAILABLE',
      });
    }

    return res.status(401).json({ message: 'Google authentication failed', code: 'GOOGLE_AUTH_FAILED' });
  }
};
