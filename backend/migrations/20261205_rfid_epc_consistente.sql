-- ValiBread: cadastro e consulta RFID passam a enxergar a etiqueta do mesmo jeito.
--
-- 1. Todo EPC/UID gravado em rfid_etiqueta fica normalizado (sem espaços, ':' e '-', maiúsculo).
--    Antes, a associação manual gravava o texto como digitado: o cadastro (que normaliza)
--    acusava conflito e a consulta (comparação exata) dizia que a etiqueta não tinha vínculo.
-- 2. Envio pendente: o novo envio do mesmo leitor substitui o anterior (correção de produto,
--    quantidade ou lote). Envio antigo sem leitor, que não aparecia na fila, também é substituído.
--    Envio de outro leitor continua bloqueando, com um código próprio (TAG_EM_ESPERA).
--
-- Pré-requisito: 20261203_leitores_exclusao_logica_auditoria.sql.

BEGIN;

CREATE OR REPLACE FUNCTION public.rfid_normalizar_epc(p_epc text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
  SELECT upper(regexp_replace(btrim(p_epc), '[[:space:]:-]', '', 'g'));
$$;

-- Duas etiquetas que viram o mesmo código precisam de revisão manual antes da migração.
DO $$
DECLARE
  v_repetidas text;
BEGIN
  SELECT string_agg(format('%s (ids %s)', normalizado, ids), '; ') INTO v_repetidas
    FROM (
      SELECT public.rfid_normalizar_epc(epc) AS normalizado, string_agg(id_rfid::text, ', ') AS ids
        FROM public.rfid_etiqueta GROUP BY 1 HAVING count(*) > 1
    ) repetidas;
  IF v_repetidas IS NOT NULL THEN
    RAISE EXCEPTION 'Etiquetas duplicadas após normalizar: %. Corrija antes de aplicar.', v_repetidas;
  END IF;
END;
$$;

-- Corrige os códigos já gravados fora do padrão (o histórico antigo não é alterado).
SELECT set_config('valibread.exclusao_logica', 'on', true);
UPDATE public.rfid_etiqueta SET epc = public.rfid_normalizar_epc(epc)
 WHERE epc IS DISTINCT FROM public.rfid_normalizar_epc(epc);
SELECT set_config('valibread.exclusao_logica', 'off', true);

-- Daqui para frente, qualquer gravação é normalizada pelo banco.
-- O nome começa com "a_" para rodar antes dos outros gatilhos da tabela.
CREATE FUNCTION public.rfid_etiqueta_normalizar_epc()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.epc := public.rfid_normalizar_epc(NEW.epc);
  RETURN NEW;
END;
$$;

CREATE TRIGGER a_rfid_etiqueta_normalizar_epc
  BEFORE INSERT OR UPDATE OF epc ON public.rfid_etiqueta
  FOR EACH ROW EXECUTE FUNCTION public.rfid_etiqueta_normalizar_epc();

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
  IF EXISTS (SELECT 1 FROM public.rfid_etiqueta WHERE epc = v_epc) THEN
    RAISE EXCEPTION 'Esta etiqueta já está cadastrada. Use o modo Leitura para ver o pacote.'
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

REVOKE ALL ON FUNCTION public.rfid_normalizar_epc(text), public.rfid_etiqueta_normalizar_epc()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_normalizar_epc(text) TO service_role;
REVOKE ALL ON FUNCTION public.rfid_receber_cadastro_local(text, integer, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_receber_cadastro_local(text, integer, integer, integer, integer)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
