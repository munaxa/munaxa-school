import { NextResponse, type NextRequest } from 'next/server';
import { NONCE_HEADER, freshNonce, pageContentSecurityPolicy } from './lib/content-security';

/**
 * A nonce per page. Next reads it from the request's policy and puts it on its own scripts, the
 * root layout reads it from {@link NONCE_HEADER} for the theme script, and the browser gets the
 * same policy, so a script without this page's nonce does not run.
 */
export const middleware = (request: NextRequest): NextResponse => {
  const nonce = freshNonce();
  const policy = pageContentSecurityPolicy({
    production: process.env.NODE_ENV === 'production',
    nonce,
  });
  const headers = new Headers(request.headers);
  headers.set(NONCE_HEADER, nonce);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
};

export const config = {
  // Pages only: assets, the API proxy and the admin's own API routes carry no scripts.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/|maplibre/).*)'],
};
