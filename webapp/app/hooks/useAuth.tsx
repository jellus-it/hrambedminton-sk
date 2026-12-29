import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Amplify } from 'aws-amplify';
import {
  autoSignIn as autoSignInAmplify,
  confirmSignIn as confirmSignInAmplify,
  confirmSignUp as confirmSignUpAmplify,
  fetchAuthSession as fetchAuthSessionAmplify,
  fetchUserAttributes as fetchUserAttributesAmplify,
  getCurrentUser,
  resendSignUpCode as resendSignUpCodeAmplify,
  signIn as signInAmplify,
  signOut as signOutAmplify,
  signUp as signUpAmplify,
} from 'aws-amplify/auth';
import 'aws-amplify/auth/enable-oauth-listener';
import logger from '../logger';
import { DEFAULT_PLAYER_NAME } from '../constants';

/** newCode: the code was correct, but another one was sent and has to be entered to finish the sign-in */
type ConfirmCodeResult = 'signedIn' | 'newCode';

/** What the code sent by email is for: creating a new account, or signing in to an existing one */
interface PendingCode {
  type: 'signUp' | 'signIn';
  email: string;
}

interface AuthContextType {
  user: User | null;
  hasInitialized: boolean;
  loading: boolean;
  error?: Error;
  getUser: () => Promise<User | null>;
  requestCode: (email: string) => Promise<void>;
  confirmCode: (code: string) => Promise<ConfirmCodeResult>;
  signOut: () => Promise<void>;
}

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId: import.meta.env.VITE_USER_POOL_ID as string,
      userPoolClientId: import.meta.env.VITE_USER_POOL_CLIENT_ID as string,
      loginWith: {
        email: true,
        // oauth: {
        //   domain: import.meta.env.VITE_GOOGLE_OUATH_DOMAIN as string,
        //   providers: [ 'Google' ],
        //   redirectSignIn: [ import.meta.env.VITE_GOOGLE_OUATH_REDIRECT_SIGN_IN as string ],
        //   redirectSignOut: [ import.meta.env.VITE_GOOGLE_OUATH_REDIRECT_SIGN_OUT as string ],
        //   responseType: "code",
        //   scopes: [ 'openid', 'email', 'profile', 'aws.cognito.signin.user.admin' ],
        // }
      },
      userAttributes: {
        email: {
          required: true,
        },
      },
      signUpVerificationMethod: 'code',
    },
  },
});

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export function AuthProvider({ children }: { children: ReactNode }): ReactNode {
  const [user, setUser] = useState<User | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date>(new Date());
  const [loading, setLoading] = useState<boolean>(false);
  const [hasInitialized, setHasInitialized] = useState<boolean>(false);
  const pendingCode = useRef<PendingCode | null>(null);

  useEffect(() => {
    const initializeAuth = async () => {
      try {
        // Check if this is an OAuth callback URL
        const urlParams = new URLSearchParams(window.location.search);
        const hasOAuthParams = urlParams.has('code') || urlParams.has('state');

        if (hasOAuthParams && !window.location.pathname.includes('strava')) {
          logger.debug('OAuth callback detected, handling callback...');
          await handleOAuthCallback();
        } else {
          // Normal session refresh
          // await refreshSession();
          const userSession = await getUser();
          setUser(userSession);
          setLastUpdate(new Date());
        }
      } catch (error) {
        logger.debug('Authentication initialization failed, user not logged in', { error });
        setUser(null);
      } finally {
        setHasInitialized(true);
      }
    };

    initializeAuth();
  }, []);

  /**
   * Sends a code to the email address. Creates the account first if there is none for the address,
   * so there is no separate sign-up.
   */
  async function requestCode(email: string): Promise<void> {
    setLoading(true);

    try {
      // The account is not confirmed yet, so it needs another sign-up code
      if (pendingCode.current?.type === 'signUp' && pendingCode.current.email === email) {
        await resendSignUpCodeAmplify({ username: email });
        return;
      }

      pendingCode.current = null;

      try {
        await signUpAmplify({
          username: email,
          options: {
            userAttributes: {
              email,
              // Required by the user pool. The real name is stored by the updateMe mutation after the first sign-in.
              name: DEFAULT_PLAYER_NAME,
            },
            autoSignIn: { authFlowType: 'USER_AUTH' },
          },
        });

        pendingCode.current = { type: 'signUp', email };
      } catch (error) {
        if (!(error instanceof Error) || error.name !== 'UsernameExistsException') {
          throw error;
        }

        await requestSignInCode(email);
      }
    } finally {
      setLoading(false);
    }
  }

  async function requestSignInCode(email: string): Promise<void> {
    const { nextStep } = await signInAmplify({
      username: email,
      options: { authFlowType: 'USER_AUTH', preferredChallenge: 'EMAIL_OTP' },
    });

    if (nextStep.signInStep === 'CONFIRM_SIGN_UP') {
      await resendSignUpCodeAmplify({ username: email });
      pendingCode.current = { type: 'signUp', email };
      return;
    }

    if (nextStep.signInStep !== 'CONFIRM_SIGN_IN_WITH_EMAIL_CODE') {
      throw new Error(`Unexpected sign-in step: ${nextStep.signInStep}`);
    }

    pendingCode.current = { type: 'signIn', email };
  }

  /**
   * Finishes the sign-in with the code sent by requestCode.
   */
  async function confirmCode(code: string): Promise<ConfirmCodeResult> {
    if (pendingCode.current === null) {
      throw new Error('No code was requested!');
    }

    const { type, email } = pendingCode.current;

    if (type === 'signUp') {
      const { nextStep } = await confirmSignUpAmplify({ username: email, confirmationCode: code });

      // The account is confirmed now, so any further code is a sign-in code
      pendingCode.current = { type: 'signIn', email };

      if (nextStep.signUpStep !== 'COMPLETE_AUTO_SIGN_IN' || !(await tryAutoSignIn())) {
        await requestSignInCode(email);
        return 'newCode';
      }
    } else {
      const { isSignedIn, nextStep } = await confirmSignInAmplify({ challengeResponse: code });

      if (!isSignedIn) {
        throw new Error(`Unexpected sign-in step: ${nextStep.signInStep}`);
      }
    }

    pendingCode.current = null;
    setUser(await getUser());
    setLastUpdate(new Date());

    return 'signedIn';
  }

  async function tryAutoSignIn(): Promise<boolean> {
    try {
      const { isSignedIn } = await autoSignInAmplify();

      return isSignedIn;
    } catch (error) {
      logger.warn('Auto sign-in after the sign-up failed', error);

      return false;
    }
  }

  async function signOut(): Promise<void> {
    await signOutAmplify();

    setUser(null);
    setLastUpdate(new Date());
  }

  async function getUser(): Promise<User | null> {
    try {
      const [user, session] = await Promise.all([fetchUserAttributesAmplify(), fetchAuthSessionAmplify()]);

      return {
        id: user.sub,
        username: user.email,
        email: user.email,
        accessToken: session.tokens?.accessToken.toString() as string,
        idToken: session.tokens?.idToken?.toString() as string,
      };
    } catch (error) {
      logger.debug('Failed to get user:', error);

      return null;
    }
  }

  async function handleOAuthCallback(): Promise<void> {
    logger.debug('Handling OAuth callback...');

    try {
      // Check if user is authenticated after OAuth redirect
      const currentUser = await getCurrentUser();
      logger.debug('OAuth callback - Current user:', currentUser);

      if (currentUser) {
        // await refreshSession();
        const userSession = await getUser();
        setUser(userSession);
        setLastUpdate(new Date());
        logger.debug('OAuth login successful');

        // Clean up the URL from OAuth parameters
        const url = new URL(window.location.href);
        url.searchParams.delete('code');
        url.searchParams.delete('state');
        window.history.replaceState({}, document.title, url.pathname);

        // Redirect to home page after successful OAuth login
        window.location.href = '/';
      }
    } catch (error) {
      logger.error('OAuth callback failed:', error);
      throw error;
    }
  }

  const memoedValue = useMemo(
    () => ({
      user: user,
      hasInitialized,
      loading,
      getUser,
      requestCode,
      confirmCode,
      signOut,
    }),
    [loading, hasInitialized, lastUpdate]
  );

  return <AuthContext.Provider value={memoedValue}>{children}</AuthContext.Provider>;
}

export default function useAuth() {
  return useContext(AuthContext);
}
