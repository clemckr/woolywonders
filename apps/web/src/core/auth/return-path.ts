/**
 * Where signing in lands: the page that sent the visitor to sign in, when it is a path of this
 * app, else home. Whatever could name another site ("//host", "/\host", a full URL) is refused.
 */
export const returnPath = (redirect: string | undefined) => {
  const { origin } = window.location;
  if (!redirect?.startsWith("/") || !URL.canParse(redirect, origin)) return "/";
  const url = new URL(redirect, origin);
  return url.origin === origin ? `${url.pathname}${url.search}${url.hash}` : "/";
};

/** The login page keeping where to go once signed in, for the links sent by email. */
export const loginUrl = (redirect: string | undefined) =>
  `${window.location.origin}/login${redirect ? `?redirect=${encodeURIComponent(redirect)}` : ""}`;
