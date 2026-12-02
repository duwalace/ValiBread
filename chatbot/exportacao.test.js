import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

test('exporta os relatórios do chatbot em PDF ou Excel', async (t) => {
  process.env.SUPABASE_URL = 'https://supabase.example.invalid';
  process.env.SUPABASE_KEY = 'chave-de-teste';

  const produto = { id_produto: 1, nome: 'Pão de aveia' };
  const pacote = { id_pacote: 2, status: 'EM_ESTOQUE' };
  const lote = {
    id_lote: 3,
    codigo_lote: 'L-01',
    data_validade: '2026-12-03',
    produto,
    pacote: [pacote],
  };
  const movimentacao = {
    data_hora: '2026-12-01T11:00:00Z',
    tipo_movimentacao: 'Saída',
    pacote: { lote },
  };
  const uploads = [];
  const registros = [];
  const filtros = [];
  let semDados = false;

  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    const { pathname, searchParams } = url;
    assert.equal(url.origin, process.env.SUPABASE_URL);
    if (pathname.startsWith('/storage/v1/object/chatbot_exports/')) {
      assert.equal(init.method, 'POST');
      uploads.push({
        nome: pathname.split('/').at(-1),
        tipo: new Headers(init.headers).get('content-type'),
        buffer: Buffer.from(init.body),
      });
      return Response.json({ Key: pathname });
    }
    assert.match(pathname, /^\/rest\/v1\//);
    if (pathname.endsWith('/chatbot_export')) {
      assert.equal(init.method, 'POST');
      const registro = JSON.parse(init.body);
      registros.push(registro);
      return Response.json({ id_export: registros.length, nome_arquivo: registro.nome_arquivo });
    }

    switch (pathname.split('/').at(-1)) {
      case 'produto':
        return Response.json([produto]);
      case 'pacote':
        return Response.json([{ ...pacote, lote }]);
      case 'lote':
        filtros.push(searchParams);
        return Response.json(semDados ? [] : [lote]);
      case 'movimentacao_estoque':
        filtros.push(searchParams);
        return Response.json([movimentacao]);
      default:
        assert.fail(`Requisição inesperada: ${pathname}`);
    }
  });

  const { ChatbotSession } = await import('./index.js');
  const relatorios = [
    { comandos: ['1'], arquivo: 'quantidade_todos_produtos', primeiraCelula: 'Produto' },
    { comandos: ['2', '2'], arquivo: 'risco_vencimento_5_dias', primeiraCelula: 'Id Lote' },
    { comandos: ['3'], arquivo: 'entradas_saidas_por_produto', primeiraCelula: 'Produto' },
    { comandos: ['3', '2', '1', '2'], arquivo: 'movimentacao_P_o_de_aveia_SA_DA', primeiraCelula: 'Produto' },
    { comandos: ['4'], arquivo: 'perdas', primeiraCelula: 'Produto' },
  ];

  for (const { comandos, arquivo, primeiraCelula } of relatorios) {
    const sessao = new ChatbotSession(null, 42);
    let menu;
    for (const comando of comandos) menu = await sessao.processarEntrada(comando);
    const mostrados = menu.options;
    const qtdUploads = uploads.length;
    const escolha = await sessao.processarEntrada('*');
    assert.deepEqual(escolha.options.map(({ label }) => label), ['PDF', 'Excel', 'Voltar']);
    assert.deepEqual((await sessao.processarEntrada('9')).options, escolha.options);
    assert.deepEqual((await sessao.processarEntrada('0')).options, mostrados);
    assert.equal(uploads.length, qtdUploads);

    for (const [opcao, formato] of [['1', 'PDF'], ['2', 'Excel']]) {
      await sessao.processarEntrada('*');
      const resposta = await sessao.processarEntrada(opcao);
      const upload = uploads.at(-1);
      const registro = registros.at(-1);
      assert.match(resposta.message, new RegExp(formato));
      assert.deepEqual(resposta.options, mostrados);
      assert.deepEqual(resposta.exportacao, { id_export: registros.length, nome_arquivo: upload.nome });
      assert.equal(registro.id_usuario, 42);
      assert.equal(registro.url_arquivo, `storage://chatbot_exports/${upload.nome}`);
      assert.ok(upload.nome.startsWith(`${arquivo}_`), upload.nome);
      if (formato === 'PDF') {
        assert.ok(upload.nome.endsWith('.pdf'));
        assert.equal(upload.tipo, 'application/pdf');
        assert.equal(upload.buffer.toString('ascii', 0, 5), '%PDF-');
      } else {
        assert.ok(upload.nome.endsWith('.xlsx'));
        assert.equal(upload.tipo, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(upload.buffer);
        assert.equal(workbook.worksheets[0].getCell('A1').value, primeiraCelula);
        assert.ok(workbook.worksheets[0].getCell('A2').value);
      }
    }
  }

  assert.ok(filtros.some((filtro) => filtro.get('tipo_movimentacao')?.includes('SAÍDA')));
  assert.equal(uploads.length, 10);
  assert.equal(registros.length, 10);

  semDados = true;
  const sessao = new ChatbotSession(null, 42);
  const risco = await sessao.processarEntrada('2');
  await sessao.processarEntrada('*');
  const vazio = await sessao.processarEntrada('1');
  assert.match(vazio.message, /Nenhum lote em risco/);
  assert.deepEqual(vazio.options, risco.options);
  assert.equal(uploads.length, 10);
});
