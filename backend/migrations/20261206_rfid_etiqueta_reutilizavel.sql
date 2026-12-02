-- Etiquetas RFID reutilizáveis.
--
-- Antes: rfid_etiqueta.epc era UNIQUE e o cadastro recusava qualquer EPC que já tivesse aparecido,
-- mesmo com o pacote anterior excluído ou expedido. A etiqueta ficava inutilizada para sempre.
--
-- Agora: o EPC só não pode estar em dois produtos ativos ao mesmo tempo. Ao reutilizar,
-- a linha antiga continua ligada ao pacote anterior (inativa), com todo o histórico, e o
-- produto novo ganha uma linha própria.
--
-- Rode no SQL Editor do Supabase (banco real), depois de 20261205_rfid_epc_consistente.sql.

BEGIN;

-- 1. EPC único só entre etiquetas ativas.
DO $$
DECLARE
  v_coluna smallint;
  r record;
BEGIN
  SELECT attnum INTO STRICT v_coluna FROM pg_attribute
   WHERE attrelid = 'public.rfid_etiqueta'::regclass AND attname = 'epc';
  FOR r IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'public.rfid_etiqueta'::regclass AND contype = 'u' AND conkey = ARRAY[v_coluna]
  LOOP
    EXECUTE format('ALTER TABLE public.rfid_etiqueta DROP CONSTRAINT %I', r.conname);
  END LOOP;
  FOR r IN SELECT i.indexrelid::regclass AS indice FROM pg_index i
            WHERE i.indrelid = 'public.rfid_etiqueta'::regclass AND i.indisunique AND NOT i.indisprimary
              AND i.indnkeyatts = 1 AND i.indkey[0] = v_coluna AND i.indpred IS NULL
              AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid)
  LOOP
    EXECUTE format('DROP INDEX %s', r.indice);
  END LOOP;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS rfid_etiqueta_epc_ativa_uk
  ON public.rfid_etiqueta (epc) WHERE status = 'ATIVO';
CREATE INDEX IF NOT EXISTS rfid_etiqueta_epc_idx ON public.rfid_etiqueta (epc);

-- 2. A etiqueta está em uso se algum pacote dela ainda está no estoque.
CREATE OR REPLACE FUNCTION public.rfid_etiqueta_em_uso(p_epc text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.rfid_etiqueta e JOIN public.pacote p USING (id_pacote)
     WHERE e.epc = p_epc AND p.status IN ('EM_ESTOQUE', 'SEPARADO')
  );
$$;

-- 3. Envio pelo modo Cadastro do leitor.
CREATE OR REPLACE FUNCTION public.rfid_receber_cadastro_local(
  p_epc text, p_produto integer, p_quantidade integer, p_local integer, p_leitor integer
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_envio public.cadastro_rfid_pendente%ROWTYPE;
  v_uso jsonb;
  v_epc text := public.rfid_normalizar_epc(p_epc);
BEGIN
  v_uso := public.rfid_validar_uso_dispositivo(p_leitor, NULL, false);

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
  -- Etiqueta de pacote expedido ou excluído pode receber um produto novo.
  IF public.rfid_etiqueta_em_uso(v_epc) THEN
    RAISE EXCEPTION 'Esta etiqueta já está vinculada a um produto em estoque. Use o modo Leitura para ver o pacote.'
      USING ERRCODE = '23505', HINT = 'TAG_JA_CADASTRADA';
  END IF;

  PERFORM 1 FROM public.local_armazenamento WHERE id_local = p_local AND ativo FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O lote informado não existe ou está inativo.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_envio FROM public.cadastro_rfid_pendente WHERE epc = v_epc FOR UPDATE;
  IF FOUND THEN
    IF ROW(v_envio.id_produto, v_envio.quantidade, v_envio.id_local, v_envio.id_leitor)
       IS NOT DISTINCT FROM ROW(p_produto, p_quantidade, p_local, p_leitor) THEN
      RETURN v_envio.id;  -- mesmo envio repetido
    END IF;
    IF v_envio.id_leitor IS NOT NULL AND v_envio.id_leitor <> p_leitor THEN
      RAISE EXCEPTION 'Esta etiqueta já está na fila de outro leitor. Confirme ou descarte o envio no painel.'
        USING ERRCODE = '23505', HINT = 'TAG_EM_ESPERA';
    END IF;
    -- Mesmo leitor (correção dos dados) ou envio antigo sem leitor: o envio novo substitui o anterior.
    UPDATE public.cadastro_rfid_pendente
       SET id_produto = p_produto, quantidade = p_quantidade, id_local = p_local, lote = NULL,
           setor = 'Estoque', id_leitor = p_leitor, id_responsavel = (v_uso ->> 'id_usuario')::integer,
           id_uso_leitor = (v_uso ->> 'id_uso')::integer, recebido_em = now()
     WHERE id = v_envio.id;
    RETURN v_envio.id;
  END IF;

  INSERT INTO public.cadastro_rfid_pendente (
    epc, id_produto, quantidade, setor, id_local, id_leitor, id_responsavel, id_uso_leitor
  ) VALUES (
    v_epc, p_produto, p_quantidade, 'Estoque', p_local, p_leitor,
    (v_uso ->> 'id_usuario')::integer, (v_uso ->> 'id_uso')::integer
  )
  RETURNING id INTO v_envio.id;
  RETURN v_envio.id;
END;
$$;

-- 4. Cadastro pelo site e confirmação da fila do leitor.
CREATE OR REPLACE FUNCTION public.rfid_salvar_produto(
  p_acao text, p_usuario integer, p_epc text DEFAULT NULL,
  p_pacote integer DEFAULT NULL, p_produto integer DEFAULT NULL,
  p_local integer DEFAULT NULL, p_quantidade integer DEFAULT NULL,
  p_validade date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_epc text := upper(regexp_replace(btrim(p_epc), '[[:space:]:-]', '', 'g'));
  v_pacote public.pacote%ROWTYPE;
  v_lote public.lote%ROWTYPE;
  v_local public.local_armazenamento%ROWTYPE;
  v_origem public.local_armazenamento%ROWTYPE;
  v_etiqueta public.rfid_etiqueta%ROWTYPE;
  v_operador text;
  v_perfil text;
  v_produto text;
  v_reutilizada boolean := false;
BEGIN
  SELECT u.nome, p.nome INTO v_operador, v_perfil
  FROM public.usuario u JOIN public.perfil p USING (id_perfil)
  WHERE u.id_usuario = p_usuario AND u.ativo
  FOR SHARE OF u, p;

  IF v_operador IS NULL OR v_perfil NOT IN ('Administrador', 'Gerente', 'Operador')
     OR (p_acao IS DISTINCT FROM 'CADASTRO' AND v_perfil = 'Operador') THEN
    RAISE EXCEPTION 'Operação não autorizada.' USING ERRCODE = '42501';
  END IF;

  IF p_acao IN ('CADASTRO', 'ASSOCIACAO') AND
     (v_epc IS NULL OR v_epc !~ '^([0-9A-F]{2}){2,64}$') THEN
    RAISE EXCEPTION 'EPC inválido.' USING ERRCODE = '22023';
  END IF;
  IF p_acao IN ('CADASTRO', 'ASSOCIACAO') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
    -- Etiqueta reutilizável: só fica bloqueada se um produto ainda está no estoque com ela.
    IF public.rfid_etiqueta_em_uso(v_epc) THEN
      RAISE EXCEPTION 'Esta etiqueta já está vinculada a um produto em estoque. Use o modo Leitura para ver o pacote.'
        USING ERRCODE = '23505', HINT = 'TAG_JA_CADASTRADA';
    END IF;
    v_reutilizada := EXISTS (SELECT 1 FROM public.rfid_etiqueta WHERE epc = v_epc);
  END IF;

  IF p_acao IN ('CADASTRO', 'TRANSFERENCIA') THEN
    SELECT * INTO v_local FROM public.local_armazenamento
    WHERE id_local = p_local AND ativo FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selecione um local de armazenamento ativo.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_acao = 'CADASTRO' THEN
    IF p_quantidade IS NULL OR p_quantidade < 1 OR p_validade IS NULL OR NOT isfinite(p_validade) THEN
      RAISE EXCEPTION 'Informe uma quantidade positiva e uma validade.' USING ERRCODE = '22023';
    END IF;
    SELECT nome INTO v_produto FROM public.produto WHERE id_produto = p_produto FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produto não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.lote (codigo_lote, id_produto, data_validade, agrupamento_rfid_web)
    VALUES (format('RFID-%s-%s', p_produto, p_validade), p_produto, p_validade, true)
    ON CONFLICT (id_produto, data_validade) WHERE agrupamento_rfid_web
    DO UPDATE SET agrupamento_rfid_web = EXCLUDED.agrupamento_rfid_web
    RETURNING * INTO v_lote;

    INSERT INTO public.pacote (id_lote, quantidade, id_local, setor)
    VALUES (v_lote.id_lote, p_quantidade, p_local, v_local.localizacao)
    RETURNING * INTO v_pacote;

    INSERT INTO public.movimentacao_estoque (tipo_movimentacao, id_pacote, id_usuario)
    VALUES ('Entrada', v_pacote.id_pacote, p_usuario);
  ELSIF p_acao IN ('ASSOCIACAO', 'TRANSFERENCIA') THEN
    SELECT * INTO v_pacote FROM public.pacote WHERE id_pacote = p_pacote FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    SELECT * INTO STRICT v_lote FROM public.lote WHERE id_lote = v_pacote.id_lote FOR SHARE;
    SELECT nome INTO STRICT v_produto FROM public.produto WHERE id_produto = v_lote.id_produto FOR SHARE;
    IF p_acao = 'ASSOCIACAO' THEN
      SELECT * INTO v_local FROM public.local_armazenamento WHERE id_local = v_pacote.id_local;
    ELSE
      IF v_pacote.id_local = p_local OR v_pacote.status = 'EXPEDIDO' THEN
        RAISE EXCEPTION 'Destino ou situação do pacote inválido.' USING ERRCODE = '22023';
      END IF;
      SELECT * INTO v_origem FROM public.local_armazenamento WHERE id_local = v_pacote.id_local;
      v_origem.localizacao := coalesce(v_origem.localizacao, v_pacote.setor);
      UPDATE public.pacote SET id_local = p_local, setor = v_local.localizacao
      WHERE id_pacote = p_pacote RETURNING * INTO v_pacote;
      SELECT * INTO v_etiqueta FROM public.rfid_etiqueta WHERE id_pacote = p_pacote;
      v_epc := v_etiqueta.epc;
      INSERT INTO public.movimentacao_estoque (tipo_movimentacao, id_pacote, id_usuario)
      VALUES ('Transferência', p_pacote, p_usuario);
    END IF;
  ELSE
    RAISE EXCEPTION 'Ação inválida.' USING ERRCODE = '22023';
  END IF;

  IF p_acao IN ('CADASTRO', 'ASSOCIACAO') THEN
    -- A linha antiga continua ligada ao pacote anterior (expedido ou excluído) para o histórico;
    -- só deixa de ser a etiqueta ativa. O produto novo ganha uma linha própria.
    UPDATE public.rfid_etiqueta SET status = 'INATIVO' WHERE epc = v_epc AND status = 'ATIVO';
    INSERT INTO public.rfid_etiqueta (epc, id_pacote, status)
    VALUES (v_epc, v_pacote.id_pacote, 'ATIVO') RETURNING * INTO v_etiqueta;
  END IF;

  INSERT INTO public.historico_cadastro_rfid (
    acao, id_pacote, epc, id_produto, produto, quantidade, data_validade, id_local,
    codigo_local, localizacao, id_local_origem, codigo_local_origem, localizacao_origem,
    id_usuario, operador
  ) VALUES (
    p_acao, v_pacote.id_pacote, v_epc, v_lote.id_produto, v_produto, v_pacote.quantidade,
    v_lote.data_validade, v_pacote.id_local, v_local.codigo,
    coalesce(v_local.localizacao, v_pacote.setor), v_origem.id_local, v_origem.codigo,
    v_origem.localizacao, p_usuario, v_operador
  );

  RETURN jsonb_build_object('pacote', to_jsonb(v_pacote), 'etiqueta', to_jsonb(v_etiqueta),
    'etiqueta_reutilizada', v_reutilizada);
END;
$$;

-- 5. Restauração: não toma a etiqueta de volta se ela já está em outro produto.
CREATE OR REPLACE FUNCTION public.pacote_restaurar_excluido(
  p_id_pacote integer, p_usuario integer, p_motivo text, p_contexto jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_nome text;
  v_perfil text;
  v_motivo text := btrim(p_motivo);
  v_pacote public.pacote%ROWTYPE;
  v_etiqueta public.rfid_etiqueta%ROWTYPE;
  v_lote public.lote%ROWTYPE;
  v_produto text;
  v_local public.local_armazenamento%ROWTYPE;
  v_agora timestamptz := clock_timestamp();
  v_etiqueta_reativada boolean := false;
  v_etiqueta_reutilizada boolean := false;
  v_epc text;
BEGIN
  IF v_motivo IS NULL OR length(v_motivo) NOT BETWEEN 8 AND 500 THEN
    RAISE EXCEPTION 'Informe o motivo da restauração (8 a 500 caracteres).' USING ERRCODE = '22023';
  END IF;
  SELECT u.nome, p.nome INTO v_nome, v_perfil FROM public.usuario u JOIN public.perfil p USING (id_perfil)
   WHERE u.id_usuario = p_usuario AND u.ativo FOR SHARE OF u;
  IF v_perfil IS DISTINCT FROM 'Administrador' THEN
    RAISE EXCEPTION 'Somente o administrador restaura pacotes excluídos.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:pacote:' || p_id_pacote, 0));
  -- Mesma ordem das outras operações: primeiro a etiqueta, depois o pacote.
  SELECT epc INTO v_epc FROM public.rfid_etiqueta WHERE id_pacote = p_id_pacote;
  IF v_epc IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
  END IF;
  SELECT * INTO v_pacote FROM public.pacote WHERE id_pacote = p_id_pacote FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_pacote.status <> 'EXCLUIDO' THEN
    RAISE EXCEPTION 'Este pacote não está excluído.' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO v_etiqueta FROM public.rfid_etiqueta WHERE id_pacote = p_id_pacote FOR UPDATE;
  SELECT * INTO STRICT v_lote FROM public.lote WHERE id_lote = v_pacote.id_lote;
  SELECT nome INTO STRICT v_produto FROM public.produto WHERE id_produto = v_lote.id_produto;
  SELECT * INTO v_local FROM public.local_armazenamento WHERE id_local = v_pacote.id_local;

  PERFORM set_config('valibread.exclusao_logica', 'on', true);
  UPDATE public.pacote
     SET status = v_pacote.status_antes_exclusao, excluido_em = NULL, status_antes_exclusao = NULL
   WHERE id_pacote = p_id_pacote;
  -- Se a etiqueta já foi usada em outro produto, o pacote volta sem ela (fica inativa).
  IF v_etiqueta.id_rfid IS NOT NULL THEN
    v_etiqueta_reutilizada := EXISTS (
      SELECT 1 FROM public.rfid_etiqueta e JOIN public.pacote p USING (id_pacote)
       WHERE e.epc = v_etiqueta.epc AND e.id_rfid <> v_etiqueta.id_rfid
         AND (e.status = 'ATIVO' OR p.status IN ('EM_ESTOQUE', 'SEPARADO'))
    );
  END IF;
  -- Reativa apenas a etiqueta inativada pela exclusão. Etiqueta extraviada continua assim.
  IF v_etiqueta.id_rfid IS NOT NULL AND v_etiqueta.status = 'INATIVO' AND NOT v_etiqueta_reutilizada THEN
    UPDATE public.rfid_etiqueta SET status = 'ATIVO' WHERE id_rfid = v_etiqueta.id_rfid;
    v_etiqueta_reativada := true;
  END IF;
  PERFORM set_config('valibread.exclusao_logica', 'off', true);

  INSERT INTO public.historico_cadastro_rfid (
    acao, id_pacote, epc, id_produto, produto, quantidade, data_validade, id_local, codigo_local,
    localizacao, id_usuario, operador, id_rfid, lote_fabricacao, data_hora
  ) VALUES (
    'RESTAURACAO', p_id_pacote, v_etiqueta.epc, v_lote.id_produto, v_produto, v_pacote.quantidade,
    v_lote.data_validade, v_pacote.id_local, v_local.codigo, coalesce(v_local.localizacao, v_pacote.setor),
    p_usuario, v_nome, v_etiqueta.id_rfid, v_pacote.lote_fabricacao, v_agora
  );
  INSERT INTO public.auditoria_sistema (
    id_usuario, perfil_usuario, acao, modulo, entidade, id_registro, metodo_http, rota,
    status_http, ip_origem, user_agent, data_hora, detalhes
  ) VALUES (
    p_usuario, v_perfil, 'Restauração de pacote', 'Estoque', 'pacote', p_id_pacote::text,
    coalesce(left(p_contexto ->> 'metodo', 10), 'POST'), coalesce(left(p_contexto ->> 'rota', 500), '-'), 200,
    left(p_contexto ->> 'ip', 100), left(p_contexto ->> 'user_agent', 500), v_agora,
    jsonb_strip_nulls(jsonb_build_object(
      'id_pacote', p_id_pacote, 'epc', v_etiqueta.epc, 'id_rfid', v_etiqueta.id_rfid,
      'id_produto', v_lote.id_produto, 'produto', v_produto, 'quantidade', v_pacote.quantidade,
      'status_anterior', 'EXCLUIDO', 'status_atual', v_pacote.status_antes_exclusao,
      'excluido_em', v_pacote.excluido_em, 'etiqueta_reativada', v_etiqueta_reativada,
      'etiqueta_reutilizada', v_etiqueta_reutilizada,
      'justificativa', v_motivo, 'resultado', 'CONCLUIDA'
    ))
  );

  RETURN jsonb_build_object(
    'sucesso', true, 'id_pacote', p_id_pacote, 'situacao', v_pacote.status_antes_exclusao,
    'etiqueta_reativada', v_etiqueta_reativada, 'etiqueta_reutilizada', v_etiqueta_reutilizada
  );
END;
$$;

-- 6. Remoção administrativa da etiqueta: com reutilização pode haver várias linhas do mesmo EPC.
CREATE OR REPLACE FUNCTION public.rfid_etiqueta_excluir_segura(p_epc text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_epc text := upper(btrim(p_epc));
  v_id_pacote integer;
BEGIN
  IF v_epc IS NULL OR v_epc = '' THEN
    RAISE EXCEPTION 'EPC é obrigatório.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
  PERFORM 1 FROM public.rfid_etiqueta WHERE upper(btrim(epc)) = v_epc FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Etiqueta não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.rfid_etiqueta WHERE upper(btrim(epc)) = v_epc AND status = 'ATIVO') THEN
    RAISE EXCEPTION 'Inative ou marque a etiqueta como extraviada antes de removê-la.'
      USING ERRCODE = '22023';
  END IF;

  SELECT id_pacote INTO v_id_pacote FROM public.rfid_etiqueta
   WHERE upper(btrim(epc)) = v_epc ORDER BY id_rfid DESC LIMIT 1;
  DELETE FROM public.rfid_etiqueta WHERE upper(btrim(epc)) = v_epc;

  RETURN jsonb_build_object(
    'epc', v_epc, 'id_pacote', v_id_pacote, 'excluido', true,
    'pacote_preservado', true, 'historico_preservado', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rfid_etiqueta_em_uso(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_etiqueta_em_uso(text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
