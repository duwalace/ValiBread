BEGIN;

-- A web usa a API Express. As credenciais Supabase ficam nos serviços.
DO $$
DECLARE
  tabelas constant text[] := ARRAY[
    'alerta', 'auditoria_sistema', 'cadastro_rfid_pendente', 'chatbot_export',
    'historico_cadastro_rfid', 'leitor_rfid', 'leitura_rfid_raw', 'local_armazenamento',
    'lote', 'movimentacao_estoque', 'pacote', 'perfil', 'produto',
    'relatorio', 'rfid_etiqueta', 'sugestao_reposicao', 'usuario'
  ];
  funcoes constant text[] := ARRAY[
    'pacote_atualizar_status', 'pacote_excluir_sem_historico',
    'pacote_retornar_estoque_com_auditoria',
    'rfid_cadastrar_com_validade', 'rfid_confirmar_cadastro_leitor',
    'rfid_dispositivo_cadastrar', 'rfid_dispositivo_excluir', 'rfid_dispositivo_saida',
    'rfid_etiqueta_excluir_segura', 'rfid_receber_cadastro_leitor', 'rfid_salvar_produto',
    'usuario_admin_atualizar', 'usuario_admin_definir_ativo', 'usuario_admin_excluir',
    'usuario_admin_redefinir_senha'
  ];
  nome text;
  objeto record;
BEGIN
  FOREACH nome IN ARRAY tabelas LOOP
    IF to_regclass(format('public.%I', nome)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', nome);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', nome);
    END IF;
  END LOOP;

  FOR objeto IN
    SELECT DISTINCT ns.nspname, seq.relname
    FROM pg_depend AS dep
    JOIN pg_class AS seq ON seq.oid = dep.objid AND seq.relkind = 'S'
    JOIN pg_namespace AS ns ON ns.oid = seq.relnamespace
    JOIN pg_class AS tabela ON tabela.oid = dep.refobjid
    WHERE dep.classid = 'pg_class'::regclass
      AND dep.refclassid = 'pg_class'::regclass
      AND dep.deptype IN ('a', 'i')
      AND tabela.relnamespace = 'public'::regnamespace
      AND tabela.relname = ANY(tabelas)
  LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE %I.%I FROM PUBLIC, anon, authenticated', objeto.nspname, objeto.relname);
  END LOOP;

  FOR objeto IN
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS argumentos
    FROM pg_proc AS p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prokind = 'f'
      AND p.proname = ANY(funcoes)
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated',
      objeto.proname, objeto.argumentos);
  END LOOP;
END;
$$;

COMMIT;
