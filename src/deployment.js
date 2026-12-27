import { statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function parsePublicOrigin(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('PUBLIC_ORIGIN must be an HTTPS origin without a path.');
  }
  return url;
}

export function deploymentConfig(env = process.env) {
  const railway = Boolean(env.RAILWAY_PROJECT_ID);
  const domain = env.RAILWAY_PUBLIC_DOMAIN?.trim();
  const publicUrl = parsePublicOrigin(env.PUBLIC_ORIGIN?.trim() || (railway && domain ? 'https://' + domain : ''));
  const portText = String(env.PORT ?? 3000).trim();
  const port = Number(portText);
  const localPath = env.SQLITE_PATH?.trim();
  if (!/^\d+$/.test(portText) || port > 65535) {
    throw new Error('PORT must be a decimal TCP port between 0 and 65535.');
  }
  if (railway && !publicUrl) throw new Error('Generate a Railway public domain before deploying.');
  if (publicUrl && port === 0) throw new Error('Public hosting requires a fixed, nonzero PORT.');

  if (railway) {
    const mount = env.RAILWAY_VOLUME_MOUNT_PATH?.trim();
    if (!mount || !isAbsolute(mount) || !statSync(mount, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error('Attach a Railway persistent volume before deploying CyberShield.');
    }
    return { port, host: '0.0.0.0', publicOrigin: publicUrl.origin, databasePath: join(mount, 'cybershield.sqlite') };
  }

  if (publicUrl && (!localPath || !isAbsolute(localPath) ||
      !statSync(dirname(localPath), { throwIfNoEntry: false })?.isDirectory())) {
    throw new Error('Public hosting requires an absolute SQLITE_PATH on an existing persistent disk directory.');
  }
  return {
    port,
    host: publicUrl ? '0.0.0.0' : '127.0.0.1',
    publicOrigin: publicUrl?.origin,
    databasePath: localPath ? resolve(localPath) : fileURLToPath(new URL('../data/cybershield.sqlite', import.meta.url)),
  };
}
