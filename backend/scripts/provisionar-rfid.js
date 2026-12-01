import { createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import supabase from '../src/config/supabase.js';
import { idRfidValido, PERFIS_RFID } from '../src/services/acessoRfid.js';

const arquivos = {
  mao: '../../esp32/valibread_leitor_mao.local.h',
  avulso: '../../esp32/valibread_demo_auto/valibread_demo_auto.local.h',
};
const [acao, leitor, usuario, firmware, ...sobrando] = process.argv.slice(2);
const caminho = Object.hasOwn(arquivos, firmware) ? new URL(arquivos[firmware], import.meta.url) : null;

async function emitir() {
  const [registro, responsavel] = await Promise.all([
    supabase.from('leitor_rfid').select('id_leitor,status').eq('id_leitor', leitor).maybeSingle(),
    supabase.from('usuario').select('ativo,perfil:perfil!fk_usuario_perfil(nome)').eq('id_usuario', usuario).maybeSingle(),
  ]);
  if (registro.error || responsavel.error) throw new Error('Falha ao consultar leitor e responsável.');
  if (registro.data?.status !== 'ATIVO') throw new Error('O leitor precisa estar cadastrado e ativo.');
  if (responsavel.data?.ativo !== true || !PERFIS_RFID.includes(responsavel.data.perfil?.nome)) {
    throw new Error('O responsável precisa ser uma conta ativa com acesso ao RFID.');
  }

  const original = await readFile(caminho, 'utf8');
  const declaracaoChave = /^([^\r\n]*\bRFID_API_KEY\s*(?:\[\])?\s*=\s*)"[^"\r\n]*"\s*;[^\r\n]*$/gm;
  const declaracaoId = /^([^\r\n]*\bID_LEITOR_RFID\s*=\s*)\d+\s*;[^\r\n]*$/gm;
  const chaves = [...original.matchAll(declaracaoChave)];
  const ids = [...original.matchAll(declaracaoId)];
  if (chaves.length !== 1 || ids.length > 1) {
    throw new Error('Confira as declarações RFID_API_KEY e ID_LEITOR_RFID no cabeçalho local.');
  }

  const chave = randomBytes(32).toString('hex');
  let conteudo = original.replace(declaracaoChave, (_linha, inicio) => `${inicio}"${chave}";`);
  conteudo = ids.length
    ? conteudo.replace(declaracaoId, (_linha, inicio) => `${inicio}${leitor};`)
    : `${conteudo.trimEnd()}\nconstexpr int ID_LEITOR_RFID = ${leitor};\n`;
  const temporario = new URL(caminho.href.replace(/\.local\.h$/, '.novo.local.h'));
  try {
    await writeFile(temporario, conteudo, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Já existe um cabeçalho .novo.local.h. Verifique o provisionamento anterior.');
    throw error;
  }

  const { error } = await supabase.from('rfid_dispositivo_credencial').upsert({
    id_leitor: Number(leitor),
    id_responsavel: Number(usuario),
    chave_sha256: createHash('sha256').update(chave).digest('hex'),
  });
  if (error) {
    if (error.code) {
      await unlink(temporario);
      throw new Error(`O Supabase recusou o provisionamento (${error.code}). Confira a migração.`);
    }
    throw new Error('Confirmação do Supabase indisponível. O arquivo .novo.local.h foi preservado.');
  }
  try {
    await rename(temporario, caminho);
  } catch {
    throw new Error('Credencial ativada. Substitua o cabeçalho original pelo arquivo .novo.local.h preservado.');
  }
  console.log(`Leitor ${leitor} vinculado ao usuário ${usuario}. Cabeçalho atualizado em ${fileURLToPath(caminho)}.`);
}

async function revogar() {
  const { data, error } = await supabase.from('rfid_dispositivo_credencial')
    .update({ chave_sha256: null }).eq('id_leitor', leitor).select('id_leitor').maybeSingle();
  if (error) throw new Error(`Falha ao revogar credencial (${error.code ?? 'sem conexão'}).`);
  console.log(data ? `Credencial do leitor ${leitor} revogada.` : 'O leitor ainda não tem credencial.');
}

try {
  if (acao === 'emitir' && idRfidValido(leitor) && idRfidValido(usuario) && caminho && sobrando.length === 0) {
    await emitir();
  } else if (acao === 'revogar' && idRfidValido(leitor) && usuario === undefined) {
    await revogar();
  } else {
    throw new Error('Uso: npm run rfid:credencial -- emitir ID_LEITOR ID_USUARIO mao|avulso; ou revogar ID_LEITOR.');
  }
} catch (error) {
  if (error instanceof Error && typeof error.code !== 'string') console.error(error.message);
  else console.error('Falha local ao atualizar a credencial. Confira os arquivos e a conexão.');
  process.exitCode = 1;
}
