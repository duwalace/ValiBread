import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// A porta injetada pela plataforma tem precedência sobre a configuração local.
export const portaDaPlataforma = process.env.PORT;

// Mantém backend e chatbot usando a mesma configuração local.
const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(__dirname, '../backend/.env');

const resultado = dotenv.config({ path: envPath });

if (resultado.error && resultado.error.code !== 'ENOENT') {
  throw new Error(`[chatbot] Não foi possível carregar backend/.env: ${resultado.error.message}`);
}

export { envPath };
