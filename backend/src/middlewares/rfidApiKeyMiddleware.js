import { createHash, timingSafeEqual } from 'node:crypto';
import supabase from '../config/supabase.js';
import { PERFIS_RFID, idRfidValido } from '../services/acessoRfid.js';

export const validarApiKeyRfid = async (req, res, next) => {
  const id = req.get('X-Reader-Id');
  const chave = req.get('X-Api-Key');
  const negar = () => res.status(401).json({ erro: 'Credencial do leitor inválida ou indisponível.' });
  if (!idRfidValido(id) || !/^[0-9a-f]{64}$/.test(chave ?? '')) return negar();

  // O ID no corpo é mantido por compatibilidade com o formato das leituras.
  // A identidade usada pela API sempre vem da credencial validada.
  const idCorpo = req.body?.id_leitor;
  if (idCorpo !== undefined && (!idRfidValido(idCorpo) || Number(idCorpo) !== Number(id))) return negar();

  try {
    const { data, error } = await supabase.from('rfid_dispositivo_credencial')
      .select('id_leitor,id_responsavel,chave_sha256,leitor_rfid(status),usuario(ativo,perfil:perfil!fk_usuario_perfil(nome))')
      .eq('id_leitor', Number(id)).maybeSingle();
    if (error) throw error;
    if (!data?.chave_sha256 || data.leitor_rfid?.status !== 'ATIVO' ||
        data.usuario?.ativo !== true || !PERFIS_RFID.includes(data.usuario?.perfil?.nome)) return negar();

    const recebida = createHash('sha256').update(chave).digest();
    if (!timingSafeEqual(recebida, Buffer.from(data.chave_sha256, 'hex'))) return negar();
    req.leitorRfid = { id: data.id_leitor, responsavel: data.id_responsavel };
    return next();
  } catch (error) {
    console.error('[RFID] Falha ao validar credencial:', error.code ?? 'indisponível');
    return res.status(503).json({ erro: 'Não foi possível validar a credencial do leitor.' });
  }
};
