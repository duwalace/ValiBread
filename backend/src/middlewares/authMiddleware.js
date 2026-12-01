import jwt from 'jsonwebtoken';
import { buscarUsuarioPorId } from '../models/usuarioModel.js';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET?.trim()) throw new Error('[authMiddleware] Configure JWT_SECRET.');
if (process.env.NODE_ENV === 'production' && Buffer.byteLength(JWT_SECRET.trim()) < 32) {
  throw new Error('[authMiddleware] Use uma JWT_SECRET de pelo menos 32 bytes em produção.');
}

export const carregarSessao = async token => {
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
  const id = payload?.id_usuario;
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647 || !Number.isSafeInteger(payload?.exp)) return null;
  const usuario = await buscarUsuarioPorId(id);
  if (!usuario || usuario.ativo === false) return null;
  return { ...payload, id_perfil: usuario.id_perfil, nome_perfil: usuario.perfil?.nome };
};

export const autenticar = async (req, res, next) => {
  const token = req.headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) {
    return res.status(401).json({ erro: 'Acesso negado. Token não fornecido ou inválido.' });
  }
  try {
    const usuario = await carregarSessao(token);
    if (!usuario) return res.status(401).json({ erro: 'Sessão inválida, expirada ou inativa.' });
    req.usuario = usuario;
    return next();
  } catch {
    console.error('[authMiddleware] Falha ao validar situação da conta.');
    return res.status(503).json({ erro: 'Não foi possível validar sua conta no momento.' });
  }
};
