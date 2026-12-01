BEGIN;

CREATE TABLE public.cadastro_rfid_pendente (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  epc text NOT NULL UNIQUE CHECK (epc ~ '^([0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$'),
  id_produto integer NOT NULL REFERENCES public.produto(id_produto),
  quantidade integer NOT NULL CHECK (quantidade BETWEEN 1 AND 999),
  setor text NOT NULL CHECK (length(btrim(setor)) BETWEEN 1 AND 80),
  lote text NOT NULL CHECK (lote ~ '^[0-9]{2}$'),
  recebido_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cadastro_rfid_pendente ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cadastro_rfid_pendente FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.cadastro_rfid_pendente TO service_role;

ALTER TABLE public.pacote ADD COLUMN lote_fabricacao text;
ALTER TABLE public.historico_cadastro_rfid ADD COLUMN lote_fabricacao text;

CREATE FUNCTION public.rfid_receber_cadastro_leitor(
  p_epc text, p_produto integer, p_quantidade integer, p_setor text, p_lote text
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_pendente public.cadastro_rfid_pendente%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || p_epc, 0));
  IF EXISTS (
    SELECT 1 FROM public.rfid_etiqueta
    WHERE upper(regexp_replace(btrim(epc), '[[:space:]:-]', '', 'g')) = p_epc
  ) THEN
    RAISE EXCEPTION 'Esta etiqueta já está cadastrada.' USING ERRCODE = '23505';
  END IF;

  -- Repetir o mesmo POST após um timeout retorna o mesmo rascunho.
  SELECT * INTO v_pendente FROM public.cadastro_rfid_pendente WHERE epc = p_epc FOR UPDATE;
  IF FOUND THEN
    IF ROW(v_pendente.id_produto, v_pendente.quantidade, v_pendente.setor, v_pendente.lote)
       IS DISTINCT FROM ROW(p_produto, p_quantidade, p_setor, p_lote) THEN
      RAISE EXCEPTION 'Esta etiqueta tem um envio com outros dados no painel.' USING ERRCODE = '23505';
    END IF;
    RETURN v_pendente.id;
  END IF;

  INSERT INTO public.cadastro_rfid_pendente (epc, id_produto, quantidade, setor, lote)
  VALUES (p_epc, p_produto, p_quantidade, p_setor, p_lote) RETURNING * INTO v_pendente;
  RETURN v_pendente.id;
END;
$$;

CREATE FUNCTION public.rfid_confirmar_cadastro_leitor(
  p_id uuid, p_usuario integer, p_local integer, p_validade date
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_pendente public.cadastro_rfid_pendente%ROWTYPE;
  v_resultado jsonb;
  v_pacote integer;
BEGIN
  SELECT * INTO v_pendente FROM public.cadastro_rfid_pendente WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Envio já finalizado ou descartado.' USING ERRCODE = 'P0002';
  END IF;
  -- Mesma ordem de locks da recepção e da gravação de estoque.
  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_pendente.epc, 0));
  SELECT * INTO v_pendente FROM public.cadastro_rfid_pendente WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Envio já finalizado ou descartado.' USING ERRCODE = 'P0002';
  END IF;

  v_resultado := public.rfid_salvar_produto(
    p_acao => 'CADASTRO', p_usuario => p_usuario, p_epc => v_pendente.epc,
    p_produto => v_pendente.id_produto, p_local => p_local,
    p_quantidade => v_pendente.quantidade, p_validade => p_validade
  );
  v_pacote := (v_resultado #>> '{pacote,id_pacote}')::integer;
  UPDATE public.pacote SET lote_fabricacao = v_pendente.lote WHERE id_pacote = v_pacote;
  UPDATE public.historico_cadastro_rfid SET lote_fabricacao = v_pendente.lote
    WHERE id_pacote = v_pacote AND acao = 'CADASTRO';
  DELETE FROM public.cadastro_rfid_pendente WHERE id = p_id;
  RETURN jsonb_set(v_resultado, '{pacote,lote_fabricacao}', to_jsonb(v_pendente.lote));
END;
$$;

REVOKE ALL ON FUNCTION public.rfid_receber_cadastro_leitor(text, integer, integer, text, text),
  public.rfid_confirmar_cadastro_leitor(uuid, integer, integer, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_receber_cadastro_leitor(text, integer, integer, text, text),
  public.rfid_confirmar_cadastro_leitor(uuid, integer, integer, date) TO service_role;

COMMIT;
