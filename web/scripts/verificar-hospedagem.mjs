for (const nome of ['VITE_API_URL', 'VITE_CHATBOT_URL']) {
  const valor = process.env[nome];
  let url;
  try {
    url = new URL(valor);
  } catch {
    throw new Error(`Defina ${nome} com a origem HTTPS do serviço no Render.`);
  }

  if (url.protocol !== 'https:' || valor !== url.origin) {
    throw new Error(`${nome} deve conter somente a origem HTTPS, sem barra final.`);
  }
}
