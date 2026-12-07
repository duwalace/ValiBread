-- Cadastro manual de lote no Estoque com histórico
--
-- Antes: o botão "Novo lote de produto" fazia duas chamadas soltas
-- (POST /api/lote e POST /api/pacote). Elas só criavam o lote e o pacote:
-- não gravavam a movimentação de Entrada nem o evento CADASTRO no histórico.
-- Por isso o produto criado à mão não aparecia no histórico, só o que vinha do ESP32.
--
-- Agora: uma função faz tudo na mesma transação, como o cadastro RFID:
-- lote + pacote (com quantidade e local) + Entrada + CADASTRO no histórico.
-- Se qualquer parte falhar, nada é gravado.

BEGIN;

CREATE OR REPLACE FUNCTION public.estoque_cadastrar_manual(
  p_usuario integer,
  p_produto integer,
  p_codigo_lote text,
  p_quantidade integer,
  p_local integer,
  p_fabricacao date DEFAULT NULL,
  p_validade date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_codigo text := btrim(p_codigo_lote);
  v_operador text;
  v_perfil text;
  v_produto public.produto%ROWTYPE;
  v_local public.local_armazenamento%ROWTYPE;
  v_lote public.lote%ROWTYPE;
  v_pacote public.pacote%ROWTYPE;
  v_validade date := p_validade;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  SELECT u.nome, p.nome INTO v_operador, v_perfil
  FROM public.usuario u JOIN public.perfil p USING (id_perfil)
  WHERE u.id_usuario = p_usuario AND u.ativo
  FOR SHARE OF u, p;

  IF v_operador IS NULL OR v_perfil NOT IN ('Administrador', 'Gerente') THEN
    RAISE EXCEPTION 'Operação não autorizada.' USING ERRCODE = '42501';
  END IF;

  IF v_codigo IS NULL OR length(v_codigo) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Informe o código do lote (até 80 caracteres).' USING ERRCODE = '22023';
  END IF;

  IF p_quantidade IS NULL OR p_quantidade NOT BETWEEN 1 AND 999 THEN
    RAISE EXCEPTION 'Informe uma quantidade entre 1 e 999.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_produto FROM public.produto WHERE id_produto = p_produto FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produto não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_local FROM public.local_armazenamento
  WHERE id_local = p_local AND ativo FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selecione um local de armazenamento ativo.' USING ERRCODE = '22023';
  END IF;

  IF p_fabricacao IS NOT NULL AND (NOT isfinite(p_fabricacao) OR p_fabricacao > v_hoje) THEN
    RAISE EXCEPTION 'A data de fabricação não pode ser no futuro.' USING ERRCODE = '22023';
  END IF;

  -- Sem validade informada, usa o prazo do produto (mesma regra do cadastro RFID).
  IF v_validade IS NULL AND p_fabricacao IS NOT NULL AND v_produto.prazo_validade_dias IS NOT NULL THEN
    v_validade := p_fabricacao + v_produto.prazo_validade_dias;
  END IF;

  IF v_validade IS NOT NULL AND NOT isfinite(v_validade) THEN
    RAISE EXCEPTION 'Data de validade inválida.' USING ERRCODE = '22023';
  END IF;

  IF p_fabricacao IS NOT NULL AND v_validade IS NOT NULL AND p_fabricacao > v_validade THEN
    RAISE EXCEPTION 'A data de fabricação não pode ser depois da validade.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.lote (codigo_lote, id_produto, data_fabricacao, data_validade)
  VALUES (v_codigo, p_produto, p_fabricacao, v_validade)
  RETURNING * INTO v_lote;

  INSERT INTO public.pacote (id_lote, quantidade, id_local, setor, data_fabricacao)
  VALUES (v_lote.id_lote, p_quantidade, p_local, v_local.localizacao, p_fabricacao)
  RETURNING * INTO v_pacote;

  INSERT INTO public.movimentacao_estoque (tipo_movimentacao, id_pacote, id_usuario)
  VALUES ('Entrada', v_pacote.id_pacote, p_usuario);

  -- Sem etiqueta: o EPC fica vazio. O pacote pode receber uma etiqueta depois.
  INSERT INTO public.historico_cadastro_rfid (
    acao, id_pacote, epc, id_produto, produto, quantidade, data_validade,
    id_local, codigo_local, localizacao, id_usuario, operador
  ) VALUES (
    'CADASTRO', v_pacote.id_pacote, NULL, p_produto, v_produto.nome, p_quantidade, v_validade,
    p_local, v_local.codigo, v_local.localizacao, p_usuario, v_operador
  );

  RETURN jsonb_build_object('lote', to_jsonb(v_lote), 'pacote', to_jsonb(v_pacote));
END;
$$;

REVOKE ALL ON FUNCTION public.estoque_cadastrar_manual(integer, integer, text, integer, integer, date, date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.estoque_cadastrar_manual(integer, integer, text, integer, integer, date, date)
  TO service_role;

COMMIT;
