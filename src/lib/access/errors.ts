export class NotSignedIn extends Error {
  readonly code = "NOT_SIGNED_IN";
  constructor(message = "Sign in required") {
    super(message);
  }
}

export class AccessDenied extends Error {
  readonly code = "ACCESS_DENIED";
  constructor(message = "You don't have access to this") {
    super(message);
  }
}

export class NotFound extends Error {
  readonly code = "NOT_FOUND";
  constructor(message = "Not found") {
    super(message);
  }
}
