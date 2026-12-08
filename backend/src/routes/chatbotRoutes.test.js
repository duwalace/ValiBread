import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { buscar, download } = vi.hoisted(() => {
  process.env.JWT_SECRET = 'chave-local-de-testes-dos-documentos';
  return { buscar: vi.fn(), download: vi.fn() };
});
vi.mock('../models/usuarioModel.js', () => ({
  buscarUsuarioPorId: async id => ({ ativo: true, perfil: { nome: { 3: 'Operador', 4: 'Visitante' }[id] ?? 'Gerente' } }),
}));
vi.mock('../config/supabase.js', () => ({
  default: { from: () => ({ select: buscar }), storage: { from: () => ({ download }) } },
}));

import rotas from './chatbotRoutes.js';

const app = express();
app.use('/api/chatbot', rotas);
const token = id => `Bearer ${jwt.sign({ id_usuario: id }, process.env.JWT_SECRET, { expiresIn: '1m' })}`;
const recurso = '/api/chatbot/exports/13/download';
const arquivo = { id_export: 13, nome_arquivo: 'relatorio.xlsx', data_geracao: '2026-12-01' };

beforeEach(() => {
  vi.resetAllMocks();
  buscar.mockImplementation(() => ({
    eq: (coluna, id) => {
      expect(coluna).toBe('id_usuario');
      const data = id === 1 ? arquivo : null;
      return {
        eq: (campo, valor) => {
          expect([campo, valor]).toEqual(['id_export', 13]);
          return { maybeSingle: async () => ({ data }) };
        },
        order: () => ({ order: async () => ({ data: data ? [data] : [] }) }),
      };
    },
  }));
  download.mockResolvedValue({ data: new Blob(['planilha de teste']) });
});

describe('Documentos privados', () => {
  it('restringe o acesso ao dono com perfil autorizado', async () => {
    expect((await request(app).get(recurso)).status).toBe(401);
    expect((await request(app).get(recurso).set('Authorization', token(4))).status).toBe(403);
    // O Operador baixa o que gerou no assistente, mas nunca o arquivo de outra conta.
    expect((await request(app).get(recurso).set('Authorization', token(3))).status).toBe(404);
    expect((await request(app).get(recurso).set('Authorization', token(2))).status).toBe(404);
    expect(download).not.toHaveBeenCalled();
    const resposta = await request(app).get(recurso).set('Authorization', token(1));
    expect(resposta.status).toBe(200);
    expect(resposta.headers['content-disposition']).toContain(arquivo.nome_arquivo);
    expect(resposta.headers['cache-control']).toBe('private, no-store');
    expect(download).toHaveBeenCalledExactlyOnceWith(arquivo.nome_arquivo);
  });

  it('lista apenas metadados da própria conta', async () => {
    const listar = id => request(app).get('/api/chatbot/exports').set('Authorization', token(id));
    expect((await listar(1)).body).toEqual([arquivo]);
    expect((await listar(2)).body).toEqual([]);
    // A lista da página Documentos continua só para a gestão.
    expect((await listar(3)).status).toBe(403);
  });

  it('trata arquivo ausente sem encaminhar detalhes do Storage', async () => {
    download.mockResolvedValue({ error: { status: 400, statusCode: '404' } });
    const resposta = await request(app).get(recurso).set('Authorization', token(1));
    expect(resposta.status).toBe(404);
    expect(resposta.body).toEqual({ erro: 'Documento indisponível.' });
  });
});
