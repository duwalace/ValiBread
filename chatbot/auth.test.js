import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { obterJwtSecret } from './auth.js';

describe('obterJwtSecret', () => {
  it('retorna a chave configurada', () => {
    assert.equal(obterJwtSecret('segredo-configurado-de-teste'), 'segredo-configurado-de-teste');
  });

  it('falha quando a chave não está configurada', () => {
    assert.throws(
      () => obterJwtSecret(''),
      /JWT_SECRET não definida/
    );
  });

  it('falha quando a chave está ausente', () => {
    assert.throws(
      () => obterJwtSecret(undefined),
      /JWT_SECRET não definida/
    );
  });
});
