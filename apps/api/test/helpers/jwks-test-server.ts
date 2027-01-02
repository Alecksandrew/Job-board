import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT, exportJWK, generateKeyPair, type JWK, type KeyLike } from "jose";

export const DEFAULT_JWT_AUDIENCE = "authenticated";

export interface JwksTestServer {
  baseUrl: string;
  issuer: string;
  es256Kid: string;
  rs256Kid: string;
  es256PrivateKey: KeyLike;
  rs256PrivateKey: KeyLike;
  untrustedPrivateKey: KeyLike;
  close: () => Promise<void>;
}

export interface StartJwksTestServerOptions {
  es256Kid?: string;
  rs256Kid?: string;
}

export interface SignTestJwtOptions {
  privateKey: KeyLike | Uint8Array;
  alg: "ES256" | "RS256" | "HS256";
  kid?: string;
  issuer: string;
  audience?: string;
  sub?: string;
  claims?: Record<string, unknown>;
  issuedAt?: number;
  expiresAt?: number | string;
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

export async function startJwksTestServer(
  options: StartJwksTestServerOptions = {},
): Promise<JwksTestServer> {
  const es256Kid = options.es256Kid ?? "es256-test-key";
  const rs256Kid = options.rs256Kid ?? "rs256-test-key";

  const [es256, rs256, untrusted] = await Promise.all([
    generateKeyPair("ES256"),
    generateKeyPair("RS256"),
    generateKeyPair("ES256"),
  ]);

  const es256Jwk: JWK = {
    ...(await exportJWK(es256.publicKey)),
    kid: es256Kid,
    use: "sig",
    alg: "ES256",
  };
  const rs256Jwk: JWK = {
    ...(await exportJWK(rs256.publicKey)),
    kid: rs256Kid,
    use: "sig",
    alg: "RS256",
  };
  const jwksBody = JSON.stringify({ keys: [es256Jwk, rs256Jwk] });

  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/auth/v1/.well-known/jwks.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(jwksBody);
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    issuer: `${baseUrl}/auth/v1`,
    es256Kid,
    rs256Kid,
    es256PrivateKey: es256.privateKey,
    rs256PrivateKey: rs256.privateKey,
    untrustedPrivateKey: untrusted.privateKey,
    close: () => closeServer(server),
  };
}

export async function signTestJwt(options: SignTestJwtOptions): Promise<string> {
  const header = options.kid ? { alg: options.alg, kid: options.kid } : { alg: options.alg };
  const jwt = new SignJWT(options.claims ?? {})
    .setProtectedHeader(header)
    .setIssuer(options.issuer)
    .setAudience(options.audience ?? DEFAULT_JWT_AUDIENCE);

  if (options.sub !== undefined) {
    jwt.setSubject(options.sub);
  }

  if (options.issuedAt !== undefined) {
    jwt.setIssuedAt(options.issuedAt);
  } else {
    jwt.setIssuedAt();
  }

  jwt.setExpirationTime(options.expiresAt ?? "5m");

  return jwt.sign(options.privateKey);
}

export async function getClosedLocalUrl(): Promise<string> {
  const probe = createServer();
  await new Promise<void>((resolve) => {
    probe.listen(0, "127.0.0.1", () => resolve());
  });
  const address = probe.address() as AddressInfo;
  await closeServer(probe);
  return `http://127.0.0.1:${address.port}`;
}
