import { generateKeyPair, jwtVerify, SignJWT, type JWTPayload } from 'jose';

export interface Signer {
  /** `claims` go in as given, `undefined` ones left out. `exp` and `iat` are added unless there. */
  sign(claims: Record<string, unknown>, expiresInSeconds?: number): Promise<string>;
  /** The claims of a good token, or null. */
  verify(token: string, issuer: string, audience: string): Promise<JWTPayload | null>;
}

export async function createSigner(): Promise<Signer> {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  return {
    async sign(claims, expiresInSeconds = 3600) {
      const now = Math.floor(Date.now() / 1000);
      const payload = Object.fromEntries(
        Object.entries({ iat: now, exp: now + expiresInSeconds, ...claims }).filter(([, v]) => v !== undefined),
      );
      return new SignJWT(payload).setProtectedHeader({ alg: 'ES256', kid: 'fake' }).sign(privateKey);
    },
    async verify(token, issuer, audience) {
      try {
        const { payload } = await jwtVerify(token, publicKey, { issuer, audience, requiredClaims: ['exp', 'iat'] });
        return payload;
      } catch {
        return null;
      }
    },
  };
}
