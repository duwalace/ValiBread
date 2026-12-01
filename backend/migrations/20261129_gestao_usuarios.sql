-- ValiBread: gestão segura de contas de usuários.
-- Adiciona estado operacional e operações administrativas com proteção transacional.

ALTER TABLE public.usuario
  ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_usuario_ativo_perfil
  ON public.usuario (ativo, id_perfil);

CREATE OR REPLACE FUNCTION public.usuario_admin_atualizar(
  p_id_usuario integer,
  p_nome text,
  p_email text,
  p_id_perfil integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_usuario public.usuario%ROWTYPE;
  v_total_admins integer;
BEGIN
  IF p_id_usuario IS NULL OR p_id_usuario <= 0 THEN
    RAISE EXCEPTION 'Identificador de usuário inválido.' USING ERRCODE = '22023';
  END IF;
  IF p_nome IS NULL OR length(trim(p_nome)) < 2 THEN
    RAISE EXCEPTION 'Informe um nome com pelo menos 2 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF p_email IS NULL OR trim(p_email) !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Informe um e-mail válido.' USING ERRCODE = '22023';
  END IF;
  IF p_id_perfil NOT IN (1, 2, 3) THEN
    RAISE EXCEPTION 'Função inválida.' USING ERRCODE = '22023';
  END IF;

  -- Serializa mudanças de função entre todas as contas Administrador.
  PERFORM id_usuario FROM public.usuario
    WHERE id_perfil = 1
    ORDER BY id_usuario FOR UPDATE;

  SELECT * INTO v_usuario FROM public.usuario
    WHERE id_usuario = p_id_usuario FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF v_usuario.id_perfil = 1 AND p_id_perfil <> 1 THEN
    SELECT count(*) INTO v_total_admins FROM public.usuario
      WHERE id_perfil = 1;
    IF v_total_admins <= 1 THEN
      RAISE EXCEPTION 'Não é possível remover o último Administrador ativo.' USING ERRCODE = '23514';
    END IF;
  END IF;

  UPDATE public.usuario
    SET nome = trim(p_nome), email = lower(trim(p_email)), id_perfil = p_id_perfil
    WHERE id_usuario = p_id_usuario;

  RETURN jsonb_build_object('id_usuario', p_id_usuario, 'nome', trim(p_nome),
    'email', lower(trim(p_email)), 'id_perfil', p_id_perfil, 'ativo', v_usuario.ativo);
END;
$$;

CREATE OR REPLACE FUNCTION public.usuario_admin_definir_ativo(
  p_id_usuario integer,
  p_ativo boolean,
  p_id_executor integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_usuario public.usuario%ROWTYPE;
  v_total_admins integer;
BEGIN
  IF p_id_usuario = p_id_executor THEN
    RAISE EXCEPTION 'Você não pode desativar sua própria conta.' USING ERRCODE = '23514';
  END IF;
  PERFORM id_usuario FROM public.usuario
    WHERE id_perfil = 1 AND ativo = true
    ORDER BY id_usuario FOR UPDATE;
  SELECT * INTO v_usuario FROM public.usuario
    WHERE id_usuario = p_id_usuario FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_usuario.ativo = p_ativo THEN
    RAISE EXCEPTION 'O usuário já está nesse estado.' USING ERRCODE = '22023';
  END IF;
  IF NOT p_ativo AND v_usuario.ativo AND v_usuario.id_perfil = 1 THEN
    SELECT count(*) INTO v_total_admins FROM public.usuario
      WHERE id_perfil = 1 AND ativo = true;
    IF v_total_admins <= 1 THEN
      RAISE EXCEPTION 'Não é possível desativar o último Administrador ativo.' USING ERRCODE = '23514';
    END IF;
  END IF;
  UPDATE public.usuario SET ativo = p_ativo WHERE id_usuario = p_id_usuario;
  RETURN jsonb_build_object('id_usuario', p_id_usuario, 'ativo', p_ativo);
END;
$$;

CREATE OR REPLACE FUNCTION public.usuario_admin_excluir(
  p_id_usuario integer,
  p_id_executor integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_usuario public.usuario%ROWTYPE;
  v_total_admins integer;
BEGIN
  IF p_id_usuario = p_id_executor THEN
    RAISE EXCEPTION 'Você não pode excluir sua própria conta.' USING ERRCODE = '23514';
  END IF;
  PERFORM id_usuario FROM public.usuario
    WHERE id_perfil = 1
    ORDER BY id_usuario FOR UPDATE;
  SELECT * INTO v_usuario FROM public.usuario
    WHERE id_usuario = p_id_usuario FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_usuario.id_perfil = 1 THEN
    SELECT count(*) INTO v_total_admins FROM public.usuario
      WHERE id_perfil = 1;
    IF v_total_admins <= 1 THEN
      RAISE EXCEPTION 'Não é possível excluir o último Administrador ativo.' USING ERRCODE = '23514';
    END IF;
  END IF;
  DELETE FROM public.usuario WHERE id_usuario = p_id_usuario;
  RETURN jsonb_build_object('id_usuario', p_id_usuario, 'excluido', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.usuario_admin_redefinir_senha(
  p_id_usuario integer,
  p_senha_hash text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_id_usuario IS NULL OR p_id_usuario <= 0 OR p_senha_hash IS NULL OR length(p_senha_hash) < 20 THEN
    RAISE EXCEPTION 'Dados para redefinição de senha inválidos.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.usuario SET senha = p_senha_hash WHERE id_usuario = p_id_usuario;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  RETURN jsonb_build_object('id_usuario', p_id_usuario, 'senha_redefinida', true);
END;
$$;

REVOKE ALL ON FUNCTION public.usuario_admin_atualizar(integer, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.usuario_admin_definir_ativo(integer, boolean, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.usuario_admin_excluir(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.usuario_admin_redefinir_senha(integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.usuario_admin_atualizar(integer, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.usuario_admin_definir_ativo(integer, boolean, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.usuario_admin_excluir(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.usuario_admin_redefinir_senha(integer, text) TO service_role;
