-- ValiBread: gestão de leitores ESP32, associação com funcionários,
-- exclusão lógica de pacotes e histórico protegido.
--
-- Pré-requisito: 20261202_rfid_sem_dono.sql e 20261202_rfid_uso_e_exclusoes.sql.
-- Preserva todos os dados existentes. Execute uma única vez no SQL Editor do Supabase.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.rfid_uso_leitor') IS NULL
     OR to_regprocedure('public.rfid_dispositivo_operacao_interna(text,text,integer,integer,integer)') IS NULL THEN
    RAISE EXCEPTION 'Aplique antes as migrações de 02/12/2026 (rfid_sem_dono e rfid_uso_e_exclusoes).';
  END IF;
  IF to_regprocedure('public.pacote_excluir_logico(integer,integer,text,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'Esta migração já foi aplicada.';
  END IF;
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 1. Exclusão lógica do pacote
-- ─────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_restricao record;
BEGIN
  FOR v_restricao IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.pacote'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.pacote DROP CONSTRAINT %I', v_restricao.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.pacote
  ADD COLUMN excluido_em timestamptz,
  ADD COLUMN status_antes_exclusao varchar,
  ADD CONSTRAINT pacote_status_check
    CHECK (status IN ('EM_ESTOQUE', 'SEPARADO', 'EXPEDIDO', 'EXCLUIDO')),
  ADD CONSTRAINT pacote_exclusao_logica_check
    CHECK ((status = 'EXCLUIDO') = (excluido_em IS NOT NULL)
       AND (status <> 'EXCLUIDO' OR status_antes_exclusao IN ('EM_ESTOQUE', 'SEPARADO')));

CREATE INDEX pacote_excluidos_idx ON public.pacote (excluido_em DESC) WHERE status = 'EXCLUIDO';

-- ─────────────────────────────────────────────────────────────
-- 2. Associação leitor x funcionário: quem associou e quem encerrou
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.rfid_uso_leitor
  ADD COLUMN id_responsavel_associacao integer REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  ADD COLUMN responsavel_associacao text,
  ADD COLUMN id_responsavel_encerramento integer REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  ADD COLUMN responsavel_encerramento text;

CREATE INDEX IF NOT EXISTS rfid_uso_leitor_historico_idx ON public.rfid_uso_leitor (id_leitor, iniciado_em DESC);
CREATE INDEX IF NOT EXISTS rfid_uso_leitor_usuario_idx ON public.rfid_uso_leitor (id_usuario, iniciado_em DESC);

-- ─────────────────────────────────────────────────────────────
-- 3. Cada registro feito por um leitor aponta para a associação vigente.
--    O setor e o funcionário ficam na associação, sem duplicar texto.
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.movimentacao_estoque
  ADD COLUMN id_uso_leitor integer REFERENCES public.rfid_uso_leitor(id_uso);
ALTER TABLE public.leitura_rfid_raw
  ADD COLUMN id_uso_leitor integer REFERENCES public.rfid_uso_leitor(id_uso);
ALTER TABLE public.cadastro_rfid_pendente
  ADD COLUMN id_uso_leitor integer REFERENCES public.rfid_uso_leitor(id_uso);

-- A auditoria guarda identificadores sem chave estrangeira, como já faz com id_usuario,
-- para continuar legível mesmo que o cadastro de origem mude.
ALTER TABLE public.auditoria_sistema
  ADD COLUMN id_leitor integer,
  ADD COLUMN id_uso_leitor integer;

CREATE INDEX IF NOT EXISTS movimentacao_uso_leitor_idx ON public.movimentacao_estoque (id_uso_leitor) WHERE id_uso_leitor IS NOT NULL;
CREATE INDEX IF NOT EXISTS auditoria_leitor_data_idx ON public.auditoria_sistema (id_leitor, data_hora DESC) WHERE id_leitor IS NOT NULL;
CREATE INDEX IF NOT EXISTS historico_rfid_pacote_idx ON public.historico_cadastro_rfid (id_pacote, id_evento DESC);
CREATE INDEX IF NOT EXISTS historico_rfid_leitor_idx ON public.historico_cadastro_rfid (id_leitor, data_hora DESC) WHERE id_leitor IS NOT NULL;

-- ─────────────────────────────────────────────────────────────
-- 4. Histórico RFID: restauração e exclusões feitas pelo painel web
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.historico_cadastro_rfid
  DROP CONSTRAINT IF EXISTS historico_cadastro_rfid_acao_check,
  DROP CONSTRAINT IF EXISTS historico_rfid_exclusao_identificada_check,
  ADD CONSTRAINT historico_cadastro_rfid_acao_check
    CHECK (acao IN ('CADASTRO', 'ASSOCIACAO', 'TRANSFERENCIA', 'EXCLUSAO', 'RESTAURACAO')),
  -- Uma exclusão feita por um leitor sempre identifica a associação e o setor.
  ADD CONSTRAINT historico_rfid_exclusao_identificada_check
    CHECK (acao <> 'EXCLUSAO' OR id_leitor IS NULL
       OR (id_uso_leitor IS NOT NULL AND setor_leitor IS NOT NULL));

-- ─────────────────────────────────────────────────────────────
-- 5. Proteção dos registros históricos
--    Só é permitido preencher um vínculo vazio (ex.: id_leitor após a confirmação)
--    ou receber NULL de uma chave estrangeira ON DELETE SET NULL.
-- ─────────────────────────────────────────────────────────────
CREATE FUNCTION public.historico_bloquear_alteracao()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_antes jsonb;
  v_depois jsonb;
  v_coluna text;
  v_preenchiveis text[] := string_to_array(coalesce(TG_ARGV[0], ''), ',');
  v_anulaveis text[] := string_to_array(coalesce(TG_ARGV[1], ''), ',');
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'Os registros de % são preservados e não podem ser excluídos.', TG_TABLE_NAME
      USING ERRCODE = '42501';
  END IF;

  v_antes := to_jsonb(OLD);
  v_depois := to_jsonb(NEW);
  FOREACH v_coluna IN ARRAY v_preenchiveis || v_anulaveis LOOP
    IF (v_coluna = ANY (v_preenchiveis) AND v_antes -> v_coluna = 'null'::jsonb)
       OR (v_coluna = ANY (v_anulaveis) AND v_depois -> v_coluna = 'null'::jsonb) THEN
      v_antes := v_antes - v_coluna;
      v_depois := v_depois - v_coluna;
    END IF;
  END LOOP;

  IF v_antes IS DISTINCT FROM v_depois THEN
    RAISE EXCEPTION 'Os registros de % são preservados e não podem ser alterados.', TG_TABLE_NAME
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER historico_rfid_imutavel
  BEFORE UPDATE OR DELETE ON public.historico_cadastro_rfid
  FOR EACH ROW EXECUTE FUNCTION public.historico_bloquear_alteracao(
    'id_leitor,id_usuario,lote_fabricacao,id_uso_leitor,setor_leitor', 'id_leitor,id_usuario');
CREATE TRIGGER movimentacao_imutavel
  BEFORE UPDATE OR DELETE ON public.movimentacao_estoque
  FOR EACH ROW EXECUTE FUNCTION public.historico_bloquear_alteracao(
    'id_leitor,id_usuario,id_uso_leitor', 'id_usuario');
CREATE TRIGGER leitura_raw_imutavel
  BEFORE UPDATE OR DELETE ON public.leitura_rfid_raw
  FOR EACH ROW EXECUTE FUNCTION public.historico_bloquear_alteracao('id_uso_leitor', 'id_responsavel');
CREATE TRIGGER auditoria_imutavel
  BEFORE UPDATE OR DELETE ON public.auditoria_sistema
  FOR EACH ROW EXECUTE FUNCTION public.historico_bloquear_alteracao('', '');
-- O encerramento de uma associação é o único preenchimento permitido. Não há reabertura.
CREATE TRIGGER uso_leitor_imutavel
  BEFORE UPDATE OR DELETE ON public.rfid_uso_leitor
  FOR EACH ROW EXECUTE FUNCTION public.historico_bloquear_alteracao(
    'encerrado_em,id_responsavel_encerramento,responsavel_encerramento',
    'id_usuario,id_responsavel_associacao,id_responsavel_encerramento');

CREATE TRIGGER historico_rfid_sem_truncate BEFORE TRUNCATE ON public.historico_cadastro_rfid
  FOR EACH STATEMENT EXECUTE FUNCTION public.historico_bloquear_alteracao();
CREATE TRIGGER movimentacao_sem_truncate BEFORE TRUNCATE ON public.movimentacao_estoque
  FOR EACH STATEMENT EXECUTE FUNCTION public.historico_bloquear_alteracao();
CREATE TRIGGER leitura_raw_sem_truncate BEFORE TRUNCATE ON public.leitura_rfid_raw
  FOR EACH STATEMENT EXECUTE FUNCTION public.historico_bloquear_alteracao();
CREATE TRIGGER auditoria_sem_truncate BEFORE TRUNCATE ON public.auditoria_sistema
  FOR EACH STATEMENT EXECUTE FUNCTION public.historico_bloquear_alteracao();
CREATE TRIGGER uso_leitor_sem_truncate BEFORE TRUNCATE ON public.rfid_uso_leitor
  FOR EACH STATEMENT EXECUTE FUNCTION public.historico_bloquear_alteracao();

REVOKE UPDATE, DELETE, TRUNCATE ON public.historico_cadastro_rfid, public.movimentacao_estoque,
  public.leitura_rfid_raw, public.auditoria_sistema, public.rfid_uso_leitor
  FROM PUBLIC, anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────
-- 6. Um pacote excluído só muda pelas funções de exclusão e restauração
-- ─────────────────────────────────────────────────────────────
CREATE FUNCTION public.pacote_proteger_exclusao_logica()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_setting('valibread.exclusao_logica', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'EXCLUIDO' THEN
      RAISE EXCEPTION 'Pacotes excluídos ficam preservados para a rastreabilidade.' USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.status = 'EXCLUIDO' OR NEW.excluido_em IS NOT NULL OR NEW.status_antes_exclusao IS NOT NULL
     OR (TG_OP = 'UPDATE' AND OLD.status = 'EXCLUIDO') THEN
    RAISE EXCEPTION 'Este pacote está excluído. Somente o administrador pode restaurá-lo.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER pacote_exclusao_logica_protegida
  BEFORE INSERT OR UPDATE OR DELETE ON public.pacote
  FOR EACH ROW EXECUTE FUNCTION public.pacote_proteger_exclusao_logica();

-- A etiqueta de um pacote excluído não pode ser reativada nem receber outro pacote excluído.
CREATE FUNCTION public.rfid_etiqueta_proteger_pacote_excluido()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_setting('valibread.exclusao_logica', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.status = 'ATIVO' OR NEW.id_pacote IS DISTINCT FROM OLD.id_pacote)
     AND EXISTS (SELECT 1 FROM public.pacote WHERE id_pacote = NEW.id_pacote AND status = 'EXCLUIDO') THEN
    RAISE EXCEPTION 'A etiqueta pertence a um pacote excluído. Restaure o pacote antes.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER rfid_etiqueta_pacote_excluido
  BEFORE INSERT OR UPDATE ON public.rfid_etiqueta
  FOR EACH ROW EXECUTE FUNCTION public.rfid_etiqueta_proteger_pacote_excluido();

CREATE FUNCTION public.movimentacao_bloquear_pacote_excluido()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.pacote WHERE id_pacote = NEW.id_pacote AND status = 'EXCLUIDO') THEN
    RAISE EXCEPTION 'Pacotes excluídos não recebem movimentações.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER movimentacao_pacote_excluido
  BEFORE INSERT ON public.movimentacao_estoque
  FOR EACH ROW EXECUTE FUNCTION public.movimentacao_bloquear_pacote_excluido();

-- ─────────────────────────────────────────────────────────────
-- 7. Validação central do leitor e da associação vigente
--    O HINT carrega um código estável para o backend e o LCD.
-- ─────────────────────────────────────────────────────────────
CREATE FUNCTION public.rfid_validar_uso_dispositivo(
  p_id_leitor integer, p_id_uso integer, p_exclusao boolean
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_permite_exclusao boolean;
  v_codigo text;
  v_uso public.rfid_uso_leitor%ROWTYPE;
  v_perfil text;
  v_ativo boolean;
BEGIN
  SELECT c.permite_exclusao, l.codigo_equipamento INTO v_permite_exclusao, v_codigo
    FROM public.leitor_rfid l
    JOIN public.rfid_dispositivo_credencial c USING (id_leitor)
   WHERE l.id_leitor = p_id_leitor AND l.status = 'ATIVO' AND c.chave_sha256 IS NOT NULL
   FOR SHARE OF l, c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O leitor está inativo ou sem credencial.' USING ERRCODE = '42501', HINT = 'LEITOR_INATIVO';
  END IF;
  IF p_exclusao AND NOT v_permite_exclusao THEN
    RAISE EXCEPTION 'Este leitor não tem autorização para exclusões.' USING ERRCODE = '42501', HINT = 'EXCLUSAO_NAO_PERMITIDA';
  END IF;

  SELECT * INTO v_uso FROM public.rfid_uso_leitor
   WHERE id_leitor = p_id_leitor AND encerrado_em IS NULL
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O leitor não está associado a um funcionário.' USING ERRCODE = '42501', HINT = 'SEM_ASSOCIACAO';
  END IF;
  IF p_id_uso IS NOT NULL AND v_uso.id_uso <> p_id_uso THEN
    RAISE EXCEPTION 'A associação do leitor mudou. Consulte a etiqueta outra vez.' USING ERRCODE = '55000', HINT = 'ASSOCIACAO_ALTERADA';
  END IF;

  SELECT p.nome, u.ativo INTO v_perfil, v_ativo
    FROM public.usuario u JOIN public.perfil p USING (id_perfil)
   WHERE u.id_usuario = v_uso.id_usuario
   FOR SHARE OF u;
  IF NOT coalesce(v_ativo, false) OR v_perfil NOT IN ('Administrador', 'Gerente', 'Operador') THEN
    RAISE EXCEPTION 'O funcionário associado ao leitor está inativo.' USING ERRCODE = '42501', HINT = 'FUNCIONARIO_INATIVO';
  END IF;
  IF p_exclusao AND v_perfil NOT IN ('Administrador', 'Gerente') THEN
    RAISE EXCEPTION 'O funcionário associado não tem permissão para excluir.' USING ERRCODE = '42501', HINT = 'SEM_PERMISSAO';
  END IF;

  RETURN jsonb_build_object(
    'id_uso', v_uso.id_uso, 'id_usuario', v_uso.id_usuario, 'operador', v_uso.operador,
    'setor', v_uso.setor, 'perfil', v_perfil, 'codigo_equipamento', v_codigo,
    'permite_exclusao', v_permite_exclusao
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 8. Associar e encerrar o uso de um leitor
-- ─────────────────────────────────────────────────────────────
DROP FUNCTION public.rfid_iniciar_uso_leitor(integer, integer, text);

CREATE FUNCTION public.rfid_iniciar_uso_leitor(
  p_id_leitor integer, p_usuario integer, p_setor text, p_responsavel integer
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uso public.rfid_uso_leitor%ROWTYPE;
  v_setor text := btrim(p_setor);
  v_responsavel text;
  v_perfil_responsavel text;
  v_funcionario text;
  v_perfil_funcionario text;
BEGIN
  IF v_setor IS NULL OR length(v_setor) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Informe o setor onde o leitor será usado.' USING ERRCODE = '22023';
  END IF;

  SELECT u.nome, p.nome INTO v_responsavel, v_perfil_responsavel
    FROM public.usuario u JOIN public.perfil p USING (id_perfil)
   WHERE u.id_usuario = p_responsavel AND u.ativo FOR SHARE OF u;
  IF v_perfil_responsavel IS NULL OR v_perfil_responsavel NOT IN ('Administrador', 'Gerente') THEN
    RAISE EXCEPTION 'Somente administradores e gerentes associam leitores.' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.leitor_rfid l
    JOIN public.rfid_dispositivo_credencial c USING (id_leitor)
   WHERE l.id_leitor = p_id_leitor AND l.status = 'ATIVO' AND c.chave_sha256 IS NOT NULL
   FOR UPDATE OF l;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O leitor precisa estar ativo e com credencial.' USING ERRCODE = 'P0002';
  END IF;

  SELECT u.nome, p.nome INTO v_funcionario, v_perfil_funcionario
    FROM public.usuario u JOIN public.perfil p USING (id_perfil)
   WHERE u.id_usuario = p_usuario AND u.ativo FOR SHARE OF u;
  IF v_perfil_funcionario IS NULL OR v_perfil_funcionario NOT IN ('Administrador', 'Gerente', 'Operador') THEN
    RAISE EXCEPTION 'Selecione um funcionário ativo.' USING ERRCODE = '22023';
  END IF;
  IF v_perfil_responsavel = 'Gerente' AND v_perfil_funcionario <> 'Operador' AND p_usuario <> p_responsavel THEN
    RAISE EXCEPTION 'O gerente associa leitores a operadores ou a si mesmo.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_uso FROM public.rfid_uso_leitor
   WHERE id_leitor = p_id_leitor AND encerrado_em IS NULL;
  IF FOUND THEN
    IF v_uso.id_usuario = p_usuario AND v_uso.setor = v_setor THEN
      RETURN v_uso.id_uso;
    END IF;
    RAISE EXCEPTION 'O leitor já está associado. Encerre a associação atual primeiro.' USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.rfid_uso_leitor (
    id_leitor, id_usuario, operador, setor, id_responsavel_associacao, responsavel_associacao
  ) VALUES (p_id_leitor, p_usuario, v_funcionario, v_setor, p_responsavel, v_responsavel)
  RETURNING id_uso INTO v_uso.id_uso;
  RETURN v_uso.id_uso;
END;
$$;

CREATE OR REPLACE FUNCTION public.rfid_encerrar_uso_leitor(p_id_leitor integer, p_id_uso integer, p_usuario integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uso public.rfid_uso_leitor%ROWTYPE;
  v_perfil text;
  v_nome text;
BEGIN
  PERFORM 1 FROM public.leitor_rfid WHERE id_leitor = p_id_leitor FOR UPDATE;
  SELECT * INTO v_uso FROM public.rfid_uso_leitor
   WHERE id_uso = p_id_uso AND id_leitor = p_id_leitor AND encerrado_em IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Essa associação já foi encerrada ou mudou.' USING ERRCODE = '55000';
  END IF;

  SELECT p.nome, u.nome INTO v_perfil, v_nome FROM public.usuario u JOIN public.perfil p USING (id_perfil)
   WHERE u.id_usuario = p_usuario AND u.ativo FOR SHARE OF u;
  IF v_perfil IS NULL OR (v_perfil NOT IN ('Administrador', 'Gerente')
     AND (v_perfil <> 'Operador' OR v_uso.id_usuario IS DISTINCT FROM p_usuario)) THEN
    RAISE EXCEPTION 'Conta sem permissão para encerrar esta associação.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.rfid_uso_leitor
     SET encerrado_em = clock_timestamp(), id_responsavel_encerramento = p_usuario, responsavel_encerramento = v_nome
   WHERE id_uso = p_id_uso;
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 9. Operações do leitor de mão
-- ─────────────────────────────────────────────────────────────
CREATE FUNCTION public.rfid_dispositivo_registrar_saida(
  p_epc text, p_id_rfid integer, p_id_pacote integer, p_id_leitor integer, p_id_uso integer
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_epc text := upper(btrim(p_epc));
  v_uso jsonb;
  v_pacote public.pacote%ROWTYPE;
  v_etiqueta public.rfid_etiqueta%ROWTYPE;
  v_ultima public.movimentacao_estoque%ROWTYPE;
  v_resultado jsonb;
BEGIN
  IF v_epc IS NULL OR v_epc !~ '^([0-9A-F]{2}){4,32}$' OR coalesce(p_id_rfid, 0) < 1
     OR coalesce(p_id_pacote, 0) < 1 OR coalesce(p_id_uso, 0) < 1 THEN
    RAISE EXCEPTION 'Identificação da operação RFID inválida.' USING ERRCODE = '22023';
  END IF;
  v_uso := public.rfid_validar_uso_dispositivo(p_id_leitor, p_id_uso, false);

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
  SELECT * INTO v_pacote FROM public.pacote WHERE id_pacote = p_id_pacote FOR UPDATE;
  SELECT * INTO v_etiqueta FROM public.rfid_etiqueta
   WHERE id_rfid = p_id_rfid AND id_pacote = p_id_pacote AND epc = v_epc FOR UPDATE;
  IF v_pacote.id_pacote IS NULL OR v_etiqueta.id_rfid IS NULL THEN
    RAISE EXCEPTION 'O registro selecionado mudou. Consulte a etiqueta novamente.' USING ERRCODE = '55000', HINT = 'REGISTRO_ALTERADO';
  END IF;

  v_resultado := jsonb_build_object(
    'sucesso', true, 'epc', v_epc, 'id_rfid', p_id_rfid, 'id_pacote', p_id_pacote,
    'situacao', 'EXPEDIDO', 'id_uso', p_id_uso, 'operador', v_uso ->> 'operador', 'setor', v_uso ->> 'setor'
  );

  -- Repetição do mesmo envio após falha de rede: devolve o resultado já gravado.
  IF v_pacote.status = 'EXPEDIDO' THEN
    SELECT * INTO v_ultima FROM public.movimentacao_estoque
     WHERE id_pacote = p_id_pacote ORDER BY id_movimentacao DESC LIMIT 1;
    IF v_ultima.tipo_movimentacao = 'Saída' AND v_ultima.id_uso_leitor = p_id_uso THEN
      RETURN v_resultado || jsonb_build_object('repetida', true);
    END IF;
  END IF;

  IF v_etiqueta.status IS DISTINCT FROM 'ATIVO' THEN
    RAISE EXCEPTION 'A etiqueta está inativa ou extraviada.' USING ERRCODE = '55000', HINT = 'ETIQUETA_INATIVA';
  END IF;
  IF v_pacote.status NOT IN ('EM_ESTOQUE', 'SEPARADO') THEN
    RAISE EXCEPTION 'O pacote não está em estoque.' USING ERRCODE = '55000', HINT = 'FORA_DO_ESTOQUE';
  END IF;

  UPDATE public.pacote SET status = 'EXPEDIDO' WHERE id_pacote = p_id_pacote;
  INSERT INTO public.movimentacao_estoque (tipo_movimentacao, id_pacote, id_leitor, id_usuario, id_uso_leitor)
  VALUES ('Saída', p_id_pacote, p_id_leitor, (v_uso ->> 'id_usuario')::integer, p_id_uso);
  RETURN v_resultado || jsonb_build_object('repetida', false);
END;
$$;

-- Núcleo compartilhado da exclusão lógica (leitor e painel web). Uso interno.
CREATE FUNCTION public.pacote_aplicar_exclusao_logica(
  p_id_pacote integer, p_id_usuario integer, p_operador text, p_id_leitor integer,
  p_id_uso integer, p_setor text, p_perfil_auditoria text, p_acao_auditoria text,
  p_motivo text, p_contexto jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_pacote public.pacote%ROWTYPE;
  v_etiqueta public.rfid_etiqueta%ROWTYPE;
  v_lote public.lote%ROWTYPE;
  v_produto text;
  v_local public.local_armazenamento%ROWTYPE;
  v_agora timestamptz := clock_timestamp();
  v_detalhes jsonb;
BEGIN
  SELECT * INTO v_pacote FROM public.pacote WHERE id_pacote = p_id_pacote FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002', HINT = 'PACOTE_NAO_ENCONTRADO';
  END IF;
  IF v_pacote.status NOT IN ('EM_ESTOQUE', 'SEPARADO') THEN
    RAISE EXCEPTION 'Somente pacotes em estoque ou separados podem ser excluídos.' USING ERRCODE = '55000', HINT = 'FORA_DO_ESTOQUE';
  END IF;
  SELECT * INTO v_etiqueta FROM public.rfid_etiqueta WHERE id_pacote = p_id_pacote FOR UPDATE;
  SELECT * INTO STRICT v_lote FROM public.lote WHERE id_lote = v_pacote.id_lote;
  SELECT nome INTO STRICT v_produto FROM public.produto WHERE id_produto = v_lote.id_produto;
  SELECT * INTO v_local FROM public.local_armazenamento WHERE id_local = v_pacote.id_local;

  PERFORM set_config('valibread.exclusao_logica', 'on', true);
  UPDATE public.pacote
     SET status = 'EXCLUIDO', excluido_em = v_agora, status_antes_exclusao = v_pacote.status
   WHERE id_pacote = p_id_pacote;
  -- A etiqueta fica presa ao pacote excluído e inativa: não volta ao estoque nem é reutilizada sem revisão.
  IF v_etiqueta.id_rfid IS NOT NULL AND v_etiqueta.status = 'ATIVO' THEN
    UPDATE public.rfid_etiqueta SET status = 'INATIVO' WHERE id_rfid = v_etiqueta.id_rfid;
  END IF;
  PERFORM set_config('valibread.exclusao_logica', 'off', true);

  INSERT INTO public.historico_cadastro_rfid (
    acao, id_pacote, epc, id_produto, produto, quantidade, data_validade, id_local, codigo_local,
    localizacao, id_usuario, operador, id_leitor, id_uso_leitor, id_rfid, setor_leitor,
    lote_fabricacao, data_hora
  ) VALUES (
    'EXCLUSAO', p_id_pacote, v_etiqueta.epc, v_lote.id_produto, v_produto, v_pacote.quantidade,
    v_lote.data_validade, v_pacote.id_local, v_local.codigo, coalesce(v_local.localizacao, v_pacote.setor),
    p_id_usuario, p_operador, p_id_leitor, p_id_uso, v_etiqueta.id_rfid, p_setor,
    v_pacote.lote_fabricacao, v_agora
  );

  v_detalhes := jsonb_strip_nulls(jsonb_build_object(
    'id_pacote', p_id_pacote, 'epc', v_etiqueta.epc, 'id_rfid', v_etiqueta.id_rfid,
    'id_produto', v_lote.id_produto, 'produto', v_produto, 'quantidade', v_pacote.quantidade,
    'codigo_local', v_local.codigo, 'localizacao', coalesce(v_local.localizacao, v_pacote.setor),
    'status_anterior', v_pacote.status, 'status_atual', 'EXCLUIDO', 'operador', p_operador,
    'setor', p_setor, 'id_leitor', p_id_leitor, 'id_uso_leitor', p_id_uso,
    'codigo_equipamento', p_contexto ->> 'codigo_equipamento', 'justificativa', p_motivo,
    'resultado', 'CONCLUIDA'
  ));
  INSERT INTO public.auditoria_sistema (
    id_usuario, perfil_usuario, acao, modulo, entidade, id_registro, metodo_http, rota,
    status_http, ip_origem, user_agent, data_hora, detalhes, id_leitor, id_uso_leitor
  ) VALUES (
    p_id_usuario, p_perfil_auditoria, p_acao_auditoria, 'Estoque', 'pacote', p_id_pacote::text,
    coalesce(left(p_contexto ->> 'metodo', 10), 'POST'), coalesce(left(p_contexto ->> 'rota', 500), '-'), 200,
    left(p_contexto ->> 'ip', 100), left(p_contexto ->> 'user_agent', 500), v_agora, v_detalhes,
    p_id_leitor, p_id_uso
  );

  RETURN jsonb_build_object(
    'sucesso', true, 'id_pacote', p_id_pacote, 'epc', v_etiqueta.epc, 'id_rfid', v_etiqueta.id_rfid,
    'produto', v_produto, 'situacao', 'EXCLUIDO', 'excluido_em', v_agora, 'repetida', false
  );
END;
$$;

CREATE FUNCTION public.rfid_dispositivo_excluir_pacote(
  p_epc text, p_id_rfid integer, p_id_pacote integer, p_id_leitor integer, p_id_uso integer,
  p_contexto jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_epc text := upper(btrim(p_epc));
  v_uso jsonb;
  v_pacote public.pacote%ROWTYPE;
  v_ultimo public.historico_cadastro_rfid%ROWTYPE;
BEGIN
  IF v_epc IS NULL OR v_epc !~ '^([0-9A-F]{2}){4,32}$' OR coalesce(p_id_rfid, 0) < 1
     OR coalesce(p_id_pacote, 0) < 1 OR coalesce(p_id_uso, 0) < 1 THEN
    RAISE EXCEPTION 'Identificação da operação RFID inválida.' USING ERRCODE = '22023';
  END IF;
  -- Revalida tudo na transação: credencial ativa, autorização do leitor, associação e perfil.
  v_uso := public.rfid_validar_uso_dispositivo(p_id_leitor, p_id_uso, true);

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
  SELECT * INTO v_pacote FROM public.pacote WHERE id_pacote = p_id_pacote FOR UPDATE;
  -- A confirmação vale só para a etiqueta lida na consulta.
  PERFORM 1 FROM public.rfid_etiqueta
   WHERE id_rfid = p_id_rfid AND id_pacote = p_id_pacote AND epc = v_epc FOR UPDATE;
  IF v_pacote.id_pacote IS NULL OR NOT FOUND THEN
    RAISE EXCEPTION 'O registro selecionado mudou. Consulte a etiqueta novamente.' USING ERRCODE = '55000', HINT = 'REGISTRO_ALTERADO';
  END IF;

  IF v_pacote.status = 'EXCLUIDO' THEN
    SELECT * INTO v_ultimo FROM public.historico_cadastro_rfid
     WHERE id_pacote = p_id_pacote ORDER BY id_evento DESC LIMIT 1;
    IF v_ultimo.acao = 'EXCLUSAO' AND v_ultimo.id_uso_leitor = p_id_uso AND v_ultimo.id_leitor = p_id_leitor THEN
      RETURN jsonb_build_object('sucesso', true, 'id_pacote', p_id_pacote, 'epc', v_epc, 'id_rfid', p_id_rfid,
        'produto', v_ultimo.produto, 'situacao', 'EXCLUIDO', 'excluido_em', v_pacote.excluido_em, 'repetida', true);
    END IF;
    RAISE EXCEPTION 'Este pacote já foi excluído.' USING ERRCODE = '55000', HINT = 'JA_EXCLUIDO';
  END IF;

  RETURN public.pacote_aplicar_exclusao_logica(
    p_id_pacote, (v_uso ->> 'id_usuario')::integer, v_uso ->> 'operador', p_id_leitor, p_id_uso,
    v_uso ->> 'setor', 'Dispositivo RFID', 'Exclusão de pacote pelo leitor RFID', NULL,
    coalesce(p_contexto, '{}'::jsonb) || jsonb_build_object('codigo_equipamento', v_uso ->> 'codigo_equipamento')
  ) || jsonb_build_object('operador', v_uso ->> 'operador', 'setor', v_uso ->> 'setor');
END;
$$;

-- Exclusão lógica pelo painel web (Administrador e Gerente).
CREATE FUNCTION public.pacote_excluir_logico(
  p_id_pacote integer, p_usuario integer, p_motivo text, p_contexto jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_nome text;
  v_perfil text;
  v_motivo text := btrim(p_motivo);
BEGIN
  IF v_motivo IS NULL OR length(v_motivo) NOT BETWEEN 8 AND 500 THEN
    RAISE EXCEPTION 'Informe o motivo da exclusão (8 a 500 caracteres).' USING ERRCODE = '22023';
  END IF;
  SELECT u.nome, p.nome INTO v_nome, v_perfil FROM public.usuario u JOIN public.perfil p USING (id_perfil)
   WHERE u.id_usuario = p_usuario AND u.ativo FOR SHARE OF u;
  IF v_perfil IS NULL OR v_perfil NOT IN ('Administrador', 'Gerente') THEN
    RAISE EXCEPTION 'Conta sem permissão para excluir pacotes.' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:pacote:' || p_id_pacote, 0));
  RETURN public.pacote_aplicar_exclusao_logica(
    p_id_pacote, p_usuario, v_nome, NULL, NULL, NULL, v_perfil, 'Exclusão de pacote', v_motivo, p_contexto
  );
END;
$$;

-- Restauração: exclusiva do Administrador.
CREATE FUNCTION public.pacote_restaurar_excluido(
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
  -- Reativa apenas a etiqueta inativada pela exclusão. Etiqueta extraviada continua assim.
  IF v_etiqueta.id_rfid IS NOT NULL AND v_etiqueta.status = 'INATIVO' THEN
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
      'justificativa', v_motivo, 'resultado', 'CONCLUIDA'
    ))
  );

  RETURN jsonb_build_object(
    'sucesso', true, 'id_pacote', p_id_pacote, 'situacao', v_pacote.status_antes_exclusao,
    'etiqueta_reativada', v_etiqueta_reativada
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 10. Envio de cadastro pelo leitor: exige associação e a registra
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.rfid_receber_cadastro_local(
  p_epc text, p_produto integer, p_quantidade integer, p_local integer, p_leitor integer
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_envio public.cadastro_rfid_pendente%ROWTYPE;
  v_uso jsonb;
BEGIN
  v_uso := public.rfid_validar_uso_dispositivo(p_leitor, NULL, false);

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || p_epc, 0));
  IF EXISTS (
    SELECT 1 FROM public.rfid_etiqueta
     WHERE upper(regexp_replace(btrim(epc), '[[:space:]:-]', '', 'g')) = p_epc
  ) THEN
    RAISE EXCEPTION 'Esta etiqueta já está cadastrada.' USING ERRCODE = '23505';
  END IF;

  PERFORM 1 FROM public.local_armazenamento WHERE id_local = p_local AND ativo FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O lote informado não existe ou está inativo.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_envio FROM public.cadastro_rfid_pendente WHERE epc = p_epc FOR UPDATE;
  IF FOUND THEN
    IF ROW(v_envio.id_produto, v_envio.quantidade, v_envio.id_local, v_envio.id_leitor)
       IS DISTINCT FROM ROW(p_produto, p_quantidade, p_local, p_leitor) THEN
      RAISE EXCEPTION 'Esta etiqueta tem um envio com outros dados no painel.' USING ERRCODE = '23505';
    END IF;
    RETURN v_envio.id;
  END IF;

  INSERT INTO public.cadastro_rfid_pendente (
    epc, id_produto, quantidade, setor, id_local, id_leitor, id_responsavel, id_uso_leitor
  ) VALUES (
    p_epc, p_produto, p_quantidade, 'Estoque', p_local, p_leitor,
    (v_uso ->> 'id_usuario')::integer, (v_uso ->> 'id_uso')::integer
  )
  RETURNING id INTO v_envio.id;
  RETURN v_envio.id;
END;
$$;

-- Confirmação no painel: preserva no histórico qual leitor, associação e setor originaram o envio.
CREATE OR REPLACE FUNCTION public.rfid_confirmar_cadastro_privado(
  p_envio uuid, p_usuario integer, p_local integer, p_fabricacao date, p_validade date
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_epc text;
  v_envio public.cadastro_rfid_pendente%ROWTYPE;
  v_resultado jsonb;
  v_pacote integer;
  v_setor_uso text;
BEGIN
  SELECT epc INTO v_epc FROM public.cadastro_rfid_pendente
   WHERE id = p_envio AND id_leitor IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Envio indisponível.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
  SELECT * INTO v_envio FROM public.cadastro_rfid_pendente
   WHERE id = p_envio AND id_leitor IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Envio indisponível.' USING ERRCODE = 'P0002';
  END IF;

  IF v_envio.id_local IS NULL THEN
    v_resultado := public.rfid_cadastrar_com_validade(
      p_envio => p_envio, p_usuario => p_usuario, p_local => p_local,
      p_fabricacao => p_fabricacao, p_validade => p_validade
    );
  ELSE
    IF p_local IS DISTINCT FROM v_envio.id_local THEN
      RAISE EXCEPTION 'Confirme o lote selecionado no leitor.' USING ERRCODE = '22023';
    END IF;
    v_resultado := public.rfid_cadastrar_com_validade(
      p_usuario => p_usuario, p_local => v_envio.id_local, p_epc => v_envio.epc,
      p_produto => v_envio.id_produto, p_quantidade => v_envio.quantidade,
      p_fabricacao => p_fabricacao, p_validade => p_validade
    );
    v_pacote := (v_resultado #>> '{pacote,id_pacote}')::integer;
    UPDATE public.pacote SET setor = v_envio.setor WHERE id_pacote = v_pacote;
    v_resultado := jsonb_set(v_resultado, '{pacote,setor}', to_jsonb(v_envio.setor));
    DELETE FROM public.cadastro_rfid_pendente WHERE id = p_envio;
  END IF;

  SELECT setor INTO v_setor_uso FROM public.rfid_uso_leitor WHERE id_uso = v_envio.id_uso_leitor;
  v_pacote := (v_resultado #>> '{pacote,id_pacote}')::integer;
  UPDATE public.movimentacao_estoque
     SET id_leitor = v_envio.id_leitor, id_uso_leitor = v_envio.id_uso_leitor
   WHERE id_pacote = v_pacote AND tipo_movimentacao = 'Entrada' AND id_leitor IS NULL;
  UPDATE public.historico_cadastro_rfid
     SET id_leitor = v_envio.id_leitor, id_uso_leitor = v_envio.id_uso_leitor, setor_leitor = v_setor_uso
   WHERE id_pacote = v_pacote AND acao = 'CADASTRO' AND id_leitor IS NULL;
  RETURN v_resultado;
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 11. Permissões
-- ─────────────────────────────────────────────────────────────
-- As funções antigas do leitor operavam sem associação. Ficam no banco, sem acesso pela API.
REVOKE EXECUTE ON FUNCTION public.rfid_dispositivo_confirmar_operacao(text, text, integer, integer, integer),
  public.rfid_dispositivo_excluir_vinculo(text, integer, integer, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
  public.historico_bloquear_alteracao(),
  public.pacote_proteger_exclusao_logica(),
  public.rfid_etiqueta_proteger_pacote_excluido(),
  public.movimentacao_bloquear_pacote_excluido(),
  public.rfid_validar_uso_dispositivo(integer, integer, boolean),
  public.pacote_aplicar_exclusao_logica(integer, integer, text, integer, integer, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
  public.rfid_iniciar_uso_leitor(integer, integer, text, integer),
  public.rfid_encerrar_uso_leitor(integer, integer, integer),
  public.rfid_dispositivo_registrar_saida(text, integer, integer, integer, integer),
  public.rfid_dispositivo_excluir_pacote(text, integer, integer, integer, integer, jsonb),
  public.pacote_excluir_logico(integer, integer, text, jsonb),
  public.pacote_restaurar_excluido(integer, integer, text, jsonb),
  public.rfid_receber_cadastro_local(text, integer, integer, integer, integer),
  public.rfid_confirmar_cadastro_privado(uuid, integer, integer, date, date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.rfid_iniciar_uso_leitor(integer, integer, text, integer),
  public.rfid_encerrar_uso_leitor(integer, integer, integer),
  public.rfid_dispositivo_registrar_saida(text, integer, integer, integer, integer),
  public.rfid_dispositivo_excluir_pacote(text, integer, integer, integer, integer, jsonb),
  public.pacote_excluir_logico(integer, integer, text, jsonb),
  public.pacote_restaurar_excluido(integer, integer, text, jsonb),
  public.rfid_receber_cadastro_local(text, integer, integer, integer, integer),
  public.rfid_confirmar_cadastro_privado(uuid, integer, integer, date, date)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
