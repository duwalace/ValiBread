import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/authService.js', () => ({ realizarLogin: vi.fn(), cadastrarUsuario: vi.fn() }));
import { realizarLogin, cadastrarUsuario } from '../services/authService.js';
import { criarRotasAuth } from './authRoutes.js';
import { criarPoliticaOrigem } from '../config/origensWeb.js';

const appAuth = (opcoes) => {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', criarRotasAuth(opcoes));
  return app;
};

const credenciais = { email: 'teste@example.com', senha: 'senha-de-teste' };

beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.unstubAllEnvs());

describe('proteção de contas', () => {
  it('desabilita cadastro público em produção por padrão', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PUBLIC_SIGNUP_ENABLED', undefined);
    const app = request(appAuth());
    expect((await app.get('/api/auth/config')).body).toEqual({ cadastroPublico: false });
    expect((await app.post('/api/auth/cadastro').send({ nome: 'Pessoa', ...credenciais })).status).toBe(403);
    expect(cadastrarUsuario).not.toHaveBeenCalled();
  });

  it('permite cadastro de Operador no ambiente explicitamente habilitado', async () => {
    cadastrarUsuario.mockResolvedValue({ id: 45 });
    const app = request(appAuth({ cadastroPublico: true }));
    expect((await app.post('/api/auth/cadastro').send({ nome: 'Pessoa', ...credenciais, id_perfil: 1 })).status).toBe(201);
    expect(cadastrarUsuario).toHaveBeenCalledWith('Pessoa', credenciais.email, credenciais.senha);
  });

  it('limita novas tentativas de login antes da consulta ao banco', async () => {
    realizarLogin.mockRejectedValue(Object.assign(new Error('detalhe interno'), { code: 'CREDENCIAIS_INVALIDAS' }));
    const app = request(appAuth({ limiteLogin: 2 }));
    for (let i = 0; i < 2; i++) {
      const negado = await app.post('/api/auth/login').send(credenciais);
      expect(negado.status).toBe(401);
      expect(negado.body.erro).toBe('E-mail ou senha incorretos.');
    }
    const bloqueado = await app.post('/api/auth/login').send(credenciais);
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.headers['retry-after']).toBeDefined();
    expect(realizarLogin).toHaveBeenCalledTimes(2);
  });

  it('rejeita tipos inválidos e esconde detalhes de falhas de infraestrutura', async () => {
    const app = request(appAuth());
    expect((await app.post('/api/auth/login').send({ email: {}, senha: true })).status).toBe(400);
    expect(realizarLogin).not.toHaveBeenCalled();
    realizarLogin.mockRejectedValue(new Error('informação interna'));
    const resposta = await app.post('/api/auth/login').send(credenciais);
    expect(resposta.status).toBe(503);
    expect(resposta.body.erro).not.toContain('informação interna');
  });
});

describe('origens web', () => {
  it('permite localhost em desenvolvimento e exige origens HTTPS exatas em produção', () => {
    expect(criarPoliticaOrigem({}).aceita('http://localhost:8080')).toBe(true);
    expect(() => criarPoliticaOrigem({ NODE_ENV: 'production' })).toThrow('WEB_ALLOWED_ORIGINS');
    for (const origem of ['*', 'http://valibread.example', 'https://valibread.example/cadastro']) {
      expect(() => criarPoliticaOrigem({ NODE_ENV: 'production', WEB_ALLOWED_ORIGINS: origem })).toThrow();
    }
    const politica = criarPoliticaOrigem({ NODE_ENV: 'production', WEB_ALLOWED_ORIGINS: 'https://valibread.example/' });
    expect(politica.aceita('https://valibread.example')).toBe(true);
    expect(politica.aceita('https://outro.valibread.example')).toBe(false);
    expect(politica.aceita('null')).toBe(false);
    expect(politica.aceita(undefined)).toBe(true);
  });
});
