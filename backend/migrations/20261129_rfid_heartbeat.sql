-- Heartbeat dos leitores RFID: registra a última comunicação confirmada pelo equipamento.
ALTER TABLE public.leitor_rfid
  ADD COLUMN IF NOT EXISTS ultimo_sinal_em timestamptz;

CREATE INDEX IF NOT EXISTS idx_leitor_rfid_ultimo_sinal_em
  ON public.leitor_rfid (ultimo_sinal_em);
