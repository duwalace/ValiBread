import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { portaDaPlataforma } from './env.js';
import jwt from 'jsonwebtoken';
import { obterJwtSecret } from './auth.js';
import { ChatbotSession } from './index.js';
import supabase from './db.js';
import { criarPoliticaOrigem } from './origensWeb.js';

// Nunca usar chave fixa ou padrão: o chatbot deve compartilhar a JWT_SECRET do backend.
const JWT_SECRET = obterJwtSecret();

const app = express();
const politicaOrigem = criarPoliticaOrigem();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'no-store');
  res.vary('Origin');
  if (!politicaOrigem.aceita(req.headers.origin)) {
    return res.status(403).json({ erro: 'Origem web não autorizada.' });
  }
  next();
});
app.use(cors(politicaOrigem.cors));
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: politicaOrigem.cors,
  allowRequest: politicaOrigem.allowRequest,
  maxHttpBufferSize: 16 * 1024,
});

const perfisPermitidos = ['Administrador', 'Gerente', 'Operador'];

async function autorizar(token) {
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return { codigo: 'sessao_invalida' };
  }

  const id = payload?.id_usuario;
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647 || !Number.isSafeInteger(payload?.exp)) return { codigo: 'sessao_invalida' };

  try {
    const { data: usuario, error } = await supabase.from('usuario')
      .select('id_usuario,ativo,perfil:perfil!fk_usuario_perfil(nome)').eq('id_usuario', id).maybeSingle();
    if (error) throw error;
    if (!usuario || usuario.ativo === false) return { codigo: 'sessao_invalida' };
    if (!perfisPermitidos.includes(usuario.perfil?.nome)) return { codigo: 'sem_permissao' };
    return { usuario, expiraEm: payload.exp };
  } catch (error) {
    console.error('[chatbot] Falha ao validar permissões:', error.message);
    return { codigo: 'temporariamente_indisponivel' };
  }
}

io.use(async (socket, next) => {
  const { usuario, codigo, expiraEm } = await autorizar(socket.handshake.auth?.token);
  if (codigo) {
    const error = new Error('A conexão com o assistente foi recusada.');
    error.data = { codigo };
    return next(error);
  }
  socket.data.idUsuario = usuario.id_usuario;
  socket.data.expiraEm = expiraEm;
  next();
});

io.on('connection', (socket) => {
  const expirar = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.expiraEm * 1000 - Date.now()));
  expirar.unref();
  socket.once('disconnect', () => clearTimeout(expirar));
  const session = new ChatbotSession(socket, socket.data.idUsuario);
  let processando = false;

  socket.on('user_input', async (entrada) => {
    if (processando) return;
    processando = true;

    try {
      const { codigo } = await autorizar(socket.handshake.auth?.token);
      if (codigo) {
        socket.emit('bot_error', { codigo });
        if (codigo !== 'temporariamente_indisponivel') socket.disconnect(true);
        return;
      }
      if (!socket.connected) return;

      const comando = typeof entrada === 'string' ? entrada.trim() : '';
      if (!/^(\d{1,6}|\*)$/.test(comando)) {
        socket.emit('bot_message', {
          message: 'Opção inválida. Selecione um botão ou digite o código da opção.',
          options: session.opcoesAtuais,
        });
        return;
      }
      socket.emit('bot_message', await session.processarEntrada(comando));
    } finally {
      processando = false;
    }
  });

  socket.emit('bot_message', session.iniciar());
});

const PORT = Number(portaDaPlataforma ?? process.env.CHATBOT_PORT ?? 3002);
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Chatbot WebSocket Server rodando na porta ${PORT}`);
});
