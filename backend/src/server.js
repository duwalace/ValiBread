import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import routes from './routes/index.js';
import { criarPoliticaOrigem } from './config/origensWeb.js';
import { carregarSessao } from './middlewares/authMiddleware.js';
import { acompanharLeitor, PERFIS_RFID, salaPainelRfid, salaUsuarioRfid } from './services/acessoRfid.js';

const app = express();
const PORT = Number(process.env.PORT ?? 3000);
const politicaOrigem = criarPoliticaOrigem();
const hops = process.env.TRUST_PROXY_HOPS ?? '0';
if (!/^[0-5]$/.test(hops)) throw new Error('TRUST_PROXY_HOPS deve ser um inteiro de 0 a 5.');
app.set('trust proxy', Number(hops));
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
app.use(express.json({ limit: '32kb' }));
app.use('/api', routes);
app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') return res.status(400).json({ erro: 'O corpo da requisição deve ser JSON válido.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ erro: 'O corpo da requisição excede o limite permitido.' });
  console.error('[API] Falha inesperada ao processar a requisição.');
  return res.status(500).json({ erro: 'Não foi possível processar a requisição.' });
});

// Servidor HTTP compartilhado entre Express e Socket.IO
const httpServer = createServer(app);

// Os eventos do painel RFID são entregues às sessões autorizadas.
export const io = new Server(httpServer, {
  cors: politicaOrigem.cors,
  allowRequest: politicaOrigem.allowRequest,
  maxHttpBufferSize: 16 * 1024,
});

io.use(async (socket, next) => {
  try {
    const usuario = await carregarSessao(socket.handshake.auth?.token);
    if (usuario && PERFIS_RFID.includes(usuario.nome_perfil)) {
      socket.data.expiraEm = usuario.exp;
      socket.data.idUsuario = usuario.id_usuario;
      socket.data.perfil = usuario.nome_perfil;
      return next();
    }
  } catch {
    return next(new Error('Não foi possível validar a sessão RFID.'));
  }
  return next(new Error('A sessão RFID foi recusada.'));
});

io.on('connection', (socket) => {
  socket.join([salaPainelRfid, salaUsuarioRfid(socket.data.idUsuario)]);

  // Gestão escolhe qual leitor acompanhar na Leitura Avulsa (null = só o leitor associado à própria conta).
  socket.on('rfid:acompanhar', (idLeitor, responder) => {
    const resultado = acompanharLeitor(socket, idLeitor ?? null);
    if (typeof responder === 'function') responder(resultado);
  });

  const expirar = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.expiraEm * 1000 - Date.now()));
  expirar.unref();
  socket.once('disconnect', () => clearTimeout(expirar));
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🟢 Backend rodando na porta ${PORT}`);
  console.log(`📡 Socket.IO ativo em ws://localhost:${PORT}`);
});