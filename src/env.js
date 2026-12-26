import { loadEnvFile } from 'node:process';

export function loadProjectEnv(path = new URL('../.env', import.meta.url)) {
  try {
    loadEnvFile(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
