import { realizarLogin, cadastrarUsuario } from '../services/authService.js';

const emailValido = email => typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export const login = async (req, res) => {
  const { email, senha } = req.body ?? {};
  const endereco = typeof email === 'string' ? email.trim() : '';
  if (!emailValido(endereco) || typeof senha !== 'string' || !senha || Buffer.byteLength(senha) > 1024) {
    return res.status(400).json({ erro: 'Informe e-mail e senha válidos.' });
  }

  try {
    return res.json(await realizarLogin(endereco, senha));
  } catch (error) {
    if (error.code === 'CREDENCIAIS_INVALIDAS') {
      return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });
    }
    console.error('[Login] Falha ao validar as credenciais.');
    return res.status(503).json({ erro: 'Não foi possível entrar agora. Tente novamente.' });
  }
};

export const registrar = async (req, res) => {
  const { nome, email, senha } = req.body ?? {};
  const nomeLimpo = typeof nome === 'string' ? nome.trim() : '';
  const endereco = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (nomeLimpo.length < 2 || nomeLimpo.length > 120 || !emailValido(endereco) ||
      typeof senha !== 'string' || senha.length < 6 || Buffer.byteLength(senha) > 72) {
    return res.status(400).json({ erro: 'Informe nome, e-mail válido e uma senha de pelo menos 6 caracteres e até 72 bytes.' });
  }

  try {
    const usuario = await cadastrarUsuario(nomeLimpo, endereco, senha);
    return res.status(201).json({ mensagem: 'Usuário cadastrado com sucesso!', usuario });
  } catch (error) {
    if (error.code === 'EMAIL_EM_USO') {
      return res.status(409).json({ erro: 'Não foi possível cadastrar este e-mail. Se já tiver conta, faça login.' });
    }
    console.error('[Cadastro] Falha ao criar conta.');
    return res.status(503).json({ erro: 'Não foi possível realizar o cadastro agora. Tente novamente.' });
  }
};
