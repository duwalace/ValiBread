import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { buscarUsuarioPorEmail, buscarPerfilPorNome, inserirUsuario } from '../models/usuarioModel.js';

// C-01: Sem fallback inseguro — JWT_SECRET deve estar no .env
const JWT_SECRET = process.env.JWT_SECRET;
// Hash bcrypt de uma senha descartada, para custear também tentativas com e-mail inexistente.
const HASH_SEM_CONTA = '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAg.1cfl7p92ldGxad68LJZdL17lh';

export const realizarLogin = async (email, senhaPlana) => {

  const usuario = await buscarUsuarioPorEmail(email);

  const senhaValida = await bcrypt.compare(senhaPlana, usuario?.senha ?? HASH_SEM_CONTA);
  if (!usuario || usuario.ativo === false || !senhaValida) {
    throw Object.assign(new Error('E-mail ou senha incorretos.'), { code: 'CREDENCIAIS_INVALIDAS' });
  }

  // Gera o Token JWT com os dados que você vai precisar no frontend (React/React Native)
  const token = jwt.sign(
    { 
      id_usuario: usuario.id_usuario, 
      id_perfil: usuario.id_perfil,
      nome_perfil: usuario.perfil.nome
    },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '8h' }
  );

  return {
    token,
    usuario: {
      id: usuario.id_usuario,
      id_perfil: usuario.id_perfil,
      nome: usuario.nome,
      email: usuario.email,
      perfil: usuario.perfil.nome
    }
  };
};

export const cadastrarUsuario = async (nome, email, senhaPlana) => {
  // Cadastro público sempre recebe o menor nível de acesso permitido.
  // O perfil é resolvido no servidor; qualquer id_perfil enviado pelo cliente é ignorado.
  const perfilOperador = await buscarPerfilPorNome('Operador');
  if (!perfilOperador) {
    throw new Error('Perfil padrão de cadastro (Operador) não está configurado.');
  }

  const usuarioExistente = await buscarUsuarioPorEmail(email);
    if (usuarioExistente) {
    throw Object.assign(new Error('Este e-mail já está cadastrado no sistema.'), { code: 'EMAIL_EM_USO' });
    }

  const salt = await bcrypt.genSalt(10);
  const senhaCriptografada = await bcrypt.hash(senhaPlana, salt);

  const novoUsuario = {
    nome,
    email,
    senha: senhaCriptografada,
    id_perfil: perfilOperador.id_perfil
  };
  
    // Manda o Model salvar no banco
  const usuarioCriado = await inserirUsuario(novoUsuario);

  return {
    id: usuarioCriado.id_usuario,
    nome: usuarioCriado.nome,
    email: usuarioCriado.email
  };
};
