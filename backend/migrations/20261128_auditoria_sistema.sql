-- ValiBread: trilha de auditoria das operações administrativas e operacionais.
CREATE TABLE IF NOT EXISTS public.auditoria_sistema (
  id_auditoria bigserial PRIMARY KEY,
  id_usuario integer, -- identificador do responsável preservado mesmo se a conta for removida
  perfil_usuario text,
  acao text NOT NULL,
  modulo text NOT NULL,
  entidade text,
  id_registro text,
  metodo_http text NOT NULL,
  rota text NOT NULL,
  status_http integer NOT NULL,
  ip_origem text,
  user_agent text,
  data_hora timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auditoria_sistema_data
  ON public.auditoria_sistema (data_hora DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_sistema_usuario
  ON public.auditoria_sistema (id_usuario, data_hora DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_sistema_modulo
  ON public.auditoria_sistema (modulo, data_hora DESC);

ALTER TABLE public.auditoria_sistema ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auditoria_sistema FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.auditoria_sistema TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.auditoria_sistema_id_auditoria_seq TO service_role;
