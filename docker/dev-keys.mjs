import { generateKeyPairSync, randomBytes } from 'node:crypto';

const keys = generateKeyPairSync('ec', {
  namedCurve: 'P-256',
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const priv = Buffer.from(keys.privateKey).toString('base64');
const pub = Buffer.from(keys.publicKey).toString('base64');
const pepper = randomBytes(32).toString('hex');

process.stdout.write(
  `export JWT_KID='local'\nexport JWT_PRIVATE_KEY='${priv}'\nexport JWT_PUBLIC_KEY='${pub}'\nexport REFRESH_TOKEN_PEPPER='${pepper}'\n`,
);
