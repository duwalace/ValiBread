-- Datas com fuso horário em todas as tabelas
--
-- Algumas colunas ainda eram "timestamp without time zone". Elas guardam o
-- horário em UTC, mas sem dizer isso. Quem lia o valor (navegador, chatbot)
-- achava que era horário de Brasília e mostrava 3 horas a mais. O código
-- vinha compensando isso colando um "Z" no fim da data.
--
-- Esta migration converte essas colunas para "timestamptz". O instante
-- gravado não muda: só passa a vir com o fuso (ex.: 2026-12-07T17:00:00+00:00),
-- e cada tela converte certo para o horário de Brasília.
--
-- Pode rodar mais de uma vez: colunas já convertidas são ignoradas.

BEGIN;

-- 1. Trava de segurança
-- Confere se os valores antigos estão mesmo em UTC. Usa os cadastros RFID:
-- a "Entrada" em movimentacao_estoque e o "CADASTRO" em historico_cadastro_rfid
-- são gravados na mesma transação, e o histórico já tem fuso.
-- Se os valores parecerem estar em horário de Brasília, nada é alterado.
DO $$
DECLARE
  v_utc integer;
  v_brasilia integer;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'movimentacao_estoque'
      AND column_name = 'data_hora' AND data_type = 'timestamp without time zone'
  ) THEN
    SELECT
      count(*) FILTER (WHERE abs(extract(epoch FROM (m.data_hora AT TIME ZONE 'UTC') - h.data_hora)) <= 120),
      count(*) FILTER (WHERE abs(extract(epoch FROM (m.data_hora AT TIME ZONE 'America/Sao_Paulo') - h.data_hora)) <= 120)
    INTO v_utc, v_brasilia
    FROM public.movimentacao_estoque m
    JOIN public.historico_cadastro_rfid h ON h.id_pacote = m.id_pacote
    WHERE m.tipo_movimentacao = 'Entrada' AND h.acao = 'CADASTRO';

    RAISE NOTICE 'Conferência do fuso: % cadastros batem em UTC, % batem em horário de Brasília.', v_utc, v_brasilia;

    IF v_brasilia > v_utc THEN
      RAISE EXCEPTION 'As datas antigas parecem estar em horário de Brasília, e não em UTC. Nada foi alterado.';
    END IF;
  END IF;
END $$;

-- 2. Conversão
-- "valor AT TIME ZONE 'UTC'" diz ao banco que o valor sem fuso era UTC.
DO $$
DECLARE
  alvo record;
BEGIN
  FOR alvo IN
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.data_type = 'timestamp without time zone'
      AND (c.table_name, c.column_name) IN (
        ('movimentacao_estoque', 'data_hora'),
        ('alerta', 'data_hora'),
        ('leitura_rfid_raw', 'data_hora'),
        ('rfid_etiqueta', 'data_associacao'),
        ('relatorio', 'data_geracao'),
        ('sugestao_reposicao', 'data_sugestao'),
        ('chatbot_export', 'data_geracao')
      )
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN %I TYPE timestamptz USING %I AT TIME ZONE ''UTC''',
      alvo.table_name, alvo.column_name, alvo.column_name);
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT now()',
      alvo.table_name, alvo.column_name);
    RAISE NOTICE 'Convertida: %.%', alvo.table_name, alvo.column_name;
  END LOOP;
END $$;

-- 3. Conferência final: não pode sobrar coluna de data sem fuso.
DO $$
DECLARE
  v_restantes text;
BEGIN
  SELECT string_agg(table_name || '.' || column_name, ', ')
  INTO v_restantes
  FROM information_schema.columns
  WHERE table_schema = 'public' AND data_type = 'timestamp without time zone';

  IF v_restantes IS NOT NULL THEN
    RAISE EXCEPTION 'Ainda há colunas sem fuso: %', v_restantes;
  END IF;
END $$;

COMMIT;
