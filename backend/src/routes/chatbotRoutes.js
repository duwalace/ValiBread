import express from 'express';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { baixarExport, listarExports } from '../controllers/chatbotController.js';

const router = express.Router();

const acessoDocumentos = autorizarPerfis('Administrador', 'Gerente');
router.get('/exports', autenticar, acessoDocumentos, listarExports);
router.get('/exports/:id/download', autenticar, acessoDocumentos, baixarExport);

export default router;
