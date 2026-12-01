BEGIN;

CREATE TABLE IF NOT EXISTS public.rfid_dispositivo_credencial (
  id_leitor integer PRIMARY KEY REFERENCES public.leitor_rfid(id_leitor) ON DELETE CASCADE,
  id_responsavel integer REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  chave_sha256 text UNIQUE CHECK (chave_sha256 ~ '^[0-9a-f]{64}$')
);
ALTER TABLE public.rfid_dispositivo_credencial ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rfid_dispositivo_credencial FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.rfid_dispositivo_credencial TO service_role;

ALTER TABLE public.cadastro_rfid_pendente
  ADD COLUMN IF NOT EXISTS id_leitor integer REFERENCES public.leitor_rfid(id_leitor) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS id_responsavel integer REFERENCES public.usuario(id_usuario) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS cadastro_rfid_responsavel_recebido_idx
  ON public.cadastro_rfid_pendente (id_responsavel, recebido_em);

ALTER TABLE public.leitura_rfid_raw
  ADD COLUMN IF NOT EXISTS id_responsavel integer REFERENCES public.usuario(id_usuario) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS leitura_rfid_responsavel_data_idx
  ON public.leitura_rfid_raw (id_responsavel, data_hora DESC);

CREATE OR REPLACE FUNCTION public.rfid_receber_cadastro_privado(
  p_epc text, p_produto integer, p_quantidade integer, p_setor text, p_lote text,
  p_leitor integer, p_responsavel integer
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_envio public.cadastro_rfid_pendente%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.rfid_dispositivo_credencial c
    JOIN public.leitor_rfid l USING (id_leitor)
    JOIN public.usuario u ON u.id_usuario = c.id_responsavel
    WHERE c.id_leitor = p_leitor AND c.id_responsavel = p_responsavel
      AND c.chave_sha256 IS NOT NULL AND l.status = 'ATIVO' AND u.ativo IS TRUE
  ) THEN
    RAISE EXCEPTION 'Leitor indisponível para envio.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || p_epc, 0));
  IF EXISTS (
    SELECT 1 FROM public.rfid_etiqueta
    WHERE upper(regexp_replace(btrim(epc), '[[:space:]:-]', '', 'g')) = p_epc
  ) THEN
    RAISE EXCEPTION 'Esta etiqueta já está cadastrada.' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_envio FROM public.cadastro_rfid_pendente WHERE epc = p_epc FOR UPDATE;
  IF FOUND THEN
    IF ROW(v_envio.id_produto, v_envio.quantidade, v_envio.setor, v_envio.lote,
           v_envio.id_leitor, v_envio.id_responsavel)
       IS DISTINCT FROM ROW(p_produto, p_quantidade, p_setor, p_lote, p_leitor, p_responsavel) THEN
      RAISE EXCEPTION 'Não foi possível registrar este envio.' USING ERRCODE = '23505';
    END IF;
    RETURN v_envio.id;
  END IF;

  INSERT INTO public.cadastro_rfid_pendente
    (epc, id_produto, quantidade, setor, lote, id_leitor, id_responsavel)
  VALUES (p_epc, p_produto, p_quantidade, p_setor, p_lote, p_leitor, p_responsavel)
  RETURNING * INTO v_envio;
  RETURN v_envio.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rfid_confirmar_cadastro_privado(
  p_envio uuid, p_usuario integer, p_local integer, p_fabricacao date, p_validade date
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_epc text;
BEGIN
  SELECT epc INTO v_epc FROM public.cadastro_rfid_pendente
    WHERE id = p_envio AND id_responsavel = p_usuario;
  IF FOUND THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
    PERFORM 1 FROM public.cadastro_rfid_pendente
      WHERE id = p_envio AND id_responsavel = p_usuario FOR UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Envio indisponível.' USING ERRCODE = 'P0002';
  END IF;
  RETURN public.rfid_cadastrar_com_validade(
    p_envio => p_envio, p_usuario => p_usuario, p_local => p_local,
    p_fabricacao => p_fabricacao, p_validade => p_validade
  );
END;
$$;

REVOKE ALL ON FUNCTION
  public.rfid_receber_cadastro_privado(text, integer, integer, text, text, integer, integer),
  public.rfid_confirmar_cadastro_privado(uuid, integer, integer, date, date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.rfid_receber_cadastro_privado(text, integer, integer, text, text, integer, integer),
  public.rfid_confirmar_cadastro_privado(uuid, integer, integer, date, date)
  TO service_role;

REVOKE EXECUTE ON FUNCTION public.rfid_receber_cadastro_leitor(text, integer, integer, text, text)
  FROM service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
