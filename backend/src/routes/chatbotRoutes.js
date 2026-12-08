import express from 'express';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { baixarExport, listarExports } from '../controllers/chatbotController.js';

const router = express.Router();

// A lista fica na página Documentos (gestão). O download serve também os arquivos
// gerados pelo assistente, que os três perfis usam; o controller só entrega ao dono.
const acessoDocumentos = autorizarPerfis('Administrador', 'Gerente');
const baixarDocumentos = autorizarPerfis('Administrador', 'Gerente', 'Operador');
router.get('/exports', autenticar, acessoDocumentos, listarExports);
router.get('/exports/:id/download', autenticar, baixarDocumentos, baixarExport);

export default router;
