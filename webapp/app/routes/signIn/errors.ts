/**
 * Translation key (signIn.errors) for an error thrown by Cognito.
 */
export function getErrorKey(error: unknown): string {
  const name = error instanceof Error ? error.name : '';

  switch (name) {
    case 'CodeMismatchException':
      return 'codeMismatch';
    // NotAuthorizedException: the sign-in session is no longer valid, because it expired or there were too many wrong codes
    case 'ExpiredCodeException':
    case 'NotAuthorizedException':
      return 'codeExpired';
    case 'LimitExceededException':
    case 'TooManyFailedAttemptsException':
    case 'TooManyRequestsException':
      return 'tooManyAttempts';
    default:
      return 'default';
  }
}
