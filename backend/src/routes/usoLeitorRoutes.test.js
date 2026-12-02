import express from 'express';
import request from 'supertest';
import { beforeEach, expect, it, vi } from 'vitest';

const banco = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../config/supabase.js', () => ({ default: banco }));
vi.mock('../middlewares/auditMiddleware.js', () => ({ registrarAuditoria: () => (_req, _res, next) => next() }));
vi.mock('../models/usuarioModel.js', async (importar) => ({
  ...await importar(),
  buscarUsuarioPorId: async (id) => ({ ativo: true, perfil: { nome: id === 5 ? 'Gerente' : 'Operador' } }),
}));
vi.mock('../middlewares/authMiddleware.js', () => ({
  autenticar(req, res, next) {
    const token = req.get('Authorization');
    if (!token) return res.sendStatus(401);
    req.usuario = token === 'Bearer gerente'
      ? { id_usuario: 5, nome_perfil: 'Gerente' }
      : { id_usuario: 8, nome_perfil: 'Operador' };
    next();
  },
}));

import rfidRoutes from './rfidRoutes.js';
import localRoutes from './localRoutes.js';

const app = express();
app.use(express.json());
app.use('/api/rfid', rfidRoutes);
app.use('/api/locais', localRoutes);
const rotaUso = '/api/rfid/leitor/2/uso';

beforeEach(() => vi.resetAllMocks());

it('somente a gestão associa o leitor a um funcionário, com o responsável da sessão', async () => {
  expect((await request(app).post(rotaUso).send({ setor: 'Expedição', id_usuario: 8 })).status).toBe(401);
  expect((await request(app).post(rotaUso).set('Authorization', 'Bearer operador').send({ setor: 'Expedição', id_usuario: 8 })).status).toBe(403);
  expect((await request(app).post(rotaUso).set('Authorization', 'Bearer gerente').send({ setor: ' ', id_usuario: 8 })).status).toBe(400);
  expect((await request(app).post(rotaUso).set('Authorization', 'Bearer gerente').send({ setor: 'Expedição', id_usuario: 0 })).status).toBe(400);
  expect(banco.rpc).not.toHaveBeenCalled();
  banco.rpc.mockResolvedValueOnce({ data: 24 });
  const resposta = await request(app).post(rotaUso).set('Authorization', 'Bearer gerente')
    .send({ setor: ' Expedição ', id_usuario: 8 });
  expect(resposta.body).toEqual({ id_uso: 24 });
  expect(banco.rpc).toHaveBeenCalledExactlyOnceWith('rfid_iniciar_uso_leitor', {
    p_id_leitor: 2, p_usuario: 8, p_setor: 'Expedição', p_responsavel: 5,
  });
});

it('devolve o motivo do banco quando o gerente associa fora do seu escopo', async () => {
  banco.rpc.mockResolvedValueOnce({ error: { code: '42501', message: 'O gerente associa leitores a operadores ou a si mesmo.' } });
  const resposta = await request(app).post(rotaUso).set('Authorization', 'Bearer gerente').send({ setor: 'Expedição', id_usuario: 1 });
  expect(resposta.status).toBe(403);
  expect(resposta.body.erro).toMatch(/operadores/);
});

it('lista para o gerente apenas operadores e a própria conta', async () => {
  banco.from.mockReturnValue({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue({ data: [
      { id_usuario: 1, nome: 'Ana', perfil: { nome: 'Administrador' } },
      { id_usuario: 5, nome: 'Gil', perfil: { nome: 'Gerente' } },
      { id_usuario: 6, nome: 'Gina', perfil: { nome: 'Gerente' } },
      { id_usuario: 8, nome: 'Otto', perfil: { nome: 'Operador' } },
    ] }),
  });
  const rota = '/api/rfid/funcionarios-associaveis';
  expect((await request(app).get(rota).set('Authorization', 'Bearer operador')).status).toBe(403);
  const resposta = await request(app).get(rota).set('Authorization', 'Bearer gerente');
  expect(resposta.body.map(pessoa => pessoa.id_usuario)).toEqual([5, 8]);
});

it('mostra o histórico de associações de um leitor somente para a gestão', async () => {
  const consulta = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [{ id_uso: 3, operador: 'Otto', setor: 'Expedição' }] }),
  };
  banco.from.mockReturnValue(consulta);
  const rota = '/api/rfid/leitor/2/usos';
  expect((await request(app).get(rota).set('Authorization', 'Bearer operador')).status).toBe(403);
  const resposta = await request(app).get(rota).set('Authorization', 'Bearer gerente');
  expect(resposta.body).toEqual({ usos: [{ id_uso: 3, operador: 'Otto', setor: 'Expedição' }], tem_mais: false });
  expect(consulta.eq).toHaveBeenCalledWith('id_leitor', 2);
  expect(consulta.range).toHaveBeenCalledWith(0, 30);
});

it('mostra o funcionário e o setor para a gestão', async () => {
  const registros = [{ id_uso: 24, id_leitor: 2, id_usuario: 8, operador: 'Operador A', setor: 'Expedição' },
    { id_uso: 27, id_leitor: 3, id_usuario: 9, operador: 'Operador B', setor: 'Estoque' }];
  banco.from.mockReturnValue({
    select: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue({ data: registros }),
  });
  const consultar = (token) => request(app).get('/api/rfid/usos-ativos').set('Authorization', token);
  expect((await consultar('Bearer gerente')).body).toEqual([
    { id_uso: 24, id_leitor: 2, operador: 'Operador A', setor: 'Expedição', em_meu_nome: false },
    { id_uso: 27, id_leitor: 3, operador: 'Operador B', setor: 'Estoque', em_meu_nome: false },
  ]);
  expect((await consultar('Bearer operador')).body).toEqual([
    { id_uso: 24, id_leitor: 2, operador: 'Operador A', setor: 'Expedição', em_meu_nome: true },
    { id_uso: 27, id_leitor: 3, operador: null, setor: null, em_meu_nome: false },
  ]);
});

it('encerra somente a retirada indicada usando a sessão autenticada', async () => {
  banco.rpc.mockResolvedValueOnce({ data: null });
  const resposta = await request(app).delete(`${rotaUso}/24`).set('Authorization', 'Bearer gerente');
  expect(resposta.status).toBe(204);
  expect(banco.rpc).toHaveBeenCalledExactlyOnceWith('rfid_encerrar_uso_leitor', {
    p_id_leitor: 2, p_id_uso: 24, p_usuario: 5,
  });
});

it('reserva o histórico para a gestão e filtra as exclusões', async () => {
  const eventos = [{ acao: 'EXCLUSAO', id_pacote: 7, id_leitor: 2, id_rfid: 4, setor_leitor: 'Expedição' }];
  const consulta = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: eventos }),
  };
  const pacotes = { select: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValue({ data: [{ id_pacote: 7, status: 'EXCLUIDO' }] }) };
  banco.from.mockImplementation((tabela) => tabela === 'pacote' ? pacotes : consulta);
  const historico = '/api/locais/historico';
  expect((await request(app).get(historico).set('Authorization', 'Bearer operador')).status).toBe(403);
  const resposta = await request(app).get(historico).query({ acao: 'EXCLUSAO' }).set('Authorization', 'Bearer gerente');
  // A gestão vê se o pacote excluído continua excluído (o Administrador pode restaurar).
  expect(resposta.body).toEqual([{ ...eventos[0], situacao_pacote: 'EXCLUIDO' }]);
  expect(consulta.eq).toHaveBeenCalledExactlyOnceWith('acao', 'EXCLUSAO');
  expect(pacotes.in).toHaveBeenCalledWith('id_pacote', [7]);
});
