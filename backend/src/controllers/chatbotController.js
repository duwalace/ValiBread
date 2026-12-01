import supabase from '../config/supabase.js';

const documentosDoUsuario = (idUsuario, colunas) => supabase.from('chatbot_export')
  .select(colunas).eq('id_usuario', idUsuario);

export const listarExports = async (req, res) => {
  const { data, error } = await documentosDoUsuario(req.usuario.id_usuario, 'id_export,nome_arquivo,data_geracao')
    .order('data_geracao', { ascending: false }).order('id_export', { ascending: false });
  if (error) {
    console.error('[Documentos] Falha na listagem:', error.code);
    return res.status(503).json({ erro: 'Não foi possível listar os documentos.' });
  }
  return res.json(data);
};

export const baixarExport = async (req, res) => {
  const id = Number(req.params.id);
  if (!/^[1-9][0-9]*$/.test(req.params.id) || !Number.isSafeInteger(id)) {
    return res.status(400).json({ erro: 'Identificador de documento inválido.' });
  }

  const indisponivel = () => res.status(404).json({ erro: 'Documento indisponível.' });
  try {
    const { data: arquivo, error: erroRegistro } = await documentosDoUsuario(req.usuario.id_usuario, 'nome_arquivo')
      .eq('id_export', id).maybeSingle();
    if (erroRegistro) throw erroRegistro;
    const nome = arquivo?.nome_arquivo;
    if (typeof nome !== 'string' || !/^[A-Za-z0-9_-]+\.(?:xlsx|pdf)$/.test(nome)) return indisponivel();

    const { data, error } = await supabase.storage.from('chatbot_exports').download(nome);
    if (String(error?.statusCode ?? error?.status) === '404') return indisponivel();
    if (error) throw error;

    return res.set('Cache-Control', 'private, no-store').attachment(nome)
      .send(Buffer.from(await data.arrayBuffer()));
  } catch (error) {
    console.error('[Documentos] Falha no download:', error.code ?? error.statusCode ?? 'indisponível');
    return res.status(503).json({ erro: 'Não foi possível baixar o documento.' });
  }
};
