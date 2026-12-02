BEGIN;

ALTER TABLE public.cadastro_rfid_pendente
  ADD COLUMN id_local integer REFERENCES public.local_armazenamento(id_local),
  ALTER COLUMN lote DROP NOT NULL,
  ADD CONSTRAINT cadastro_rfid_lote_ou_local CHECK (lote IS NOT NULL OR id_local IS NOT NULL);

ALTER TABLE public.historico_cadastro_rfid
  ADD COLUMN id_leitor integer REFERENCES public.leitor_rfid(id_leitor) ON DELETE SET NULL;

ALTER TABLE public.rfid_dispositivo_credencial
  ADD COLUMN permite_exclusao boolean NOT NULL DEFAULT false;

-- Preserva a capacidade de exclusão dos leitores já habilitados por um administrador ativo.
UPDATE public.rfid_dispositivo_credencial c
   SET permite_exclusao = true
  FROM public.usuario u JOIN public.perfil p USING (id_perfil)
 WHERE c.id_responsavel = u.id_usuario AND c.chave_sha256 IS NOT NULL
   AND u.ativo AND p.nome = 'Administrador';

DROP FUNCTION IF EXISTS public.rfid_receber_cadastro_privado(text, integer, integer, text, text, integer, integer);
DROP FUNCTION IF EXISTS public.rfid_dispositivo_confirmar_operacao(text, text, integer, integer, integer, integer);
ALTER TABLE public.rfid_dispositivo_credencial DROP COLUMN id_responsavel;

CREATE FUNCTION public.rfid_receber_cadastro_local(
  p_epc text, p_produto integer, p_quantidade integer, p_local integer, p_leitor integer
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_envio public.cadastro_rfid_pendente%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.rfid_dispositivo_credencial c
    JOIN public.leitor_rfid l USING (id_leitor)
   WHERE c.id_leitor = p_leitor AND c.chave_sha256 IS NOT NULL AND l.status = 'ATIVO'
   FOR SHARE OF c, l;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leitor indisponível para envio.' USING ERRCODE = '42501';
  END IF;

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

  INSERT INTO public.cadastro_rfid_pendente (epc, id_produto, quantidade, setor, id_local, id_leitor)
  VALUES (p_epc, p_produto, p_quantidade, 'Estoque', p_local, p_leitor)
  RETURNING id INTO v_envio.id;
  RETURN v_envio.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rfid_confirmar_cadastro_privado(
  p_envio uuid, p_usuario integer, p_local integer, p_fabricacao date, p_validade date
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_epc text;
  v_envio public.cadastro_rfid_pendente%ROWTYPE;
  v_resultado jsonb;
  v_pacote integer;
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
    -- Os envios anteriores guardavam o lote de fabricação e escolhiam o local no painel.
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

  v_pacote := (v_resultado #>> '{pacote,id_pacote}')::integer;
  UPDATE public.movimentacao_estoque SET id_leitor = v_envio.id_leitor
   WHERE id_pacote = v_pacote AND tipo_movimentacao = 'Entrada';
  UPDATE public.historico_cadastro_rfid SET id_leitor = v_envio.id_leitor
   WHERE id_pacote = v_pacote AND acao = 'CADASTRO';
  RETURN v_resultado;
END;
$$;

CREATE FUNCTION public.rfid_dispositivo_confirmar_operacao(
  p_operacao text,
  p_epc text,
  p_id_rfid integer,
  p_id_pacote integer,
  p_id_leitor integer
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_epc text := upper(btrim(p_epc));
  v_permite_exclusao boolean;
  v_status_pacote text;
  v_status_etiqueta text;
  v_resultado jsonb;
BEGIN
  IF p_operacao IS NULL OR p_operacao NOT IN ('saida', 'excluir_vinculo')
     OR v_epc IS NULL OR v_epc !~ '^([0-9A-F]{2}){4,32}$'
     OR coalesce(p_id_rfid, 0) < 1 OR coalesce(p_id_pacote, 0) < 1 THEN
    RAISE EXCEPTION 'Identificação da operação RFID inválida.' USING ERRCODE = '22023';
  END IF;

  SELECT c.permite_exclusao INTO v_permite_exclusao
    FROM public.rfid_dispositivo_credencial c
    JOIN public.leitor_rfid l USING (id_leitor)
   WHERE c.id_leitor = p_id_leitor AND c.chave_sha256 IS NOT NULL AND l.status = 'ATIVO'
   FOR SHARE OF c, l;
  IF NOT FOUND OR (p_operacao = 'excluir_vinculo' AND NOT v_permite_exclusao) THEN
    RAISE EXCEPTION 'O leitor não tem permissão para esta operação.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
  SELECT status INTO v_status_pacote FROM public.pacote
   WHERE id_pacote = p_id_pacote FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O registro selecionado mudou. Consulte a etiqueta novamente.' USING ERRCODE = '55000';
  END IF;
  SELECT status INTO v_status_etiqueta FROM public.rfid_etiqueta
   WHERE id_rfid = p_id_rfid AND id_pacote = p_id_pacote AND epc = v_epc FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O registro selecionado mudou. Consulte a etiqueta novamente.' USING ERRCODE = '55000';
  END IF;

  v_resultado := jsonb_build_object(
    'sucesso', true, 'epc', v_epc, 'id_rfid', p_id_rfid, 'id_pacote', p_id_pacote
  );
  IF p_operacao = 'excluir_vinculo' THEN
    DELETE FROM public.rfid_etiqueta
     WHERE id_rfid = p_id_rfid AND id_pacote = p_id_pacote AND epc = v_epc;
    RETURN v_resultado;
  END IF;

  IF v_status_etiqueta IS DISTINCT FROM 'ATIVO' THEN
    RAISE EXCEPTION 'A etiqueta está inativa ou extraviada.' USING ERRCODE = '55000';
  END IF;
  IF v_status_pacote NOT IN ('EM_ESTOQUE', 'SEPARADO') THEN
    RAISE EXCEPTION 'O pacote já saiu do estoque.' USING ERRCODE = '55000';
  END IF;

  UPDATE public.pacote SET status = 'EXPEDIDO' WHERE id_pacote = p_id_pacote;
  INSERT INTO public.movimentacao_estoque (tipo_movimentacao, id_pacote, id_leitor)
  VALUES ('Saída', p_id_pacote, p_id_leitor);
  RETURN v_resultado || jsonb_build_object('situacao', 'EXPEDIDO');
END;
$$;

REVOKE ALL ON FUNCTION public.rfid_receber_cadastro_local(text, integer, integer, integer, integer),
  public.rfid_confirmar_cadastro_privado(uuid, integer, integer, date, date),
  public.rfid_dispositivo_confirmar_operacao(text, text, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_receber_cadastro_local(text, integer, integer, integer, integer),
  public.rfid_confirmar_cadastro_privado(uuid, integer, integer, date, date),
  public.rfid_dispositivo_confirmar_operacao(text, text, integer, integer, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
