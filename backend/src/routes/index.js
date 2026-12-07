import express from 'express';
import rfidRoutes from './rfidRoutes.js';
import estoqueRoutes from './estoqueRoutes.js';
import authRoutes from './authRoutes.js';
import dashboardRoutes from './dashboardRoutes.js';
import perfilRoutes from './perfilRoutes.js';
import usuarioRoutes from './usuarioRoutes.js';
import loteRoutes from './loteRoutes.js';
import localRoutes from './localRoutes.js';
import pacoteRoutes from './pacoteRoutes.js';
import alertaRoutes from './alertaRoutes.js';
import sugestaoRoutes from './sugestaoRoutes.js';
import relatorioRoutes from './relatorioRoutes.js';
import exportRoutes from './exportRoutes.js';
import chatbotRoutes from './chatbotRoutes.js';
import movimentacaoRoutes from './movimentacaoRoutes.js';
import auditoriaRoutes from './auditoriaRoutes.js';
import notificacaoRoutes from './notificacaoRoutes.js';

const router = express.Router();

// Autenticação (pública)
router.use('/auth', authRoutes);

// Dashboard (protegido internamente)
router.use('/dashboard', dashboardRoutes);

// Entidades independentes
router.use('/perfil', perfilRoutes);

// Entidades Nível 1
router.use('/produto', estoqueRoutes);      // /api/produto → CRUD produto
router.use('/usuario', usuarioRoutes);

// Entidades Nível 2
router.use('/lote', loteRoutes);
router.use('/locais', localRoutes);
router.use('/pacote', pacoteRoutes);
router.use('/alerta', alertaRoutes);
router.use('/sugestao', sugestaoRoutes);
router.use('/relatorio', relatorioRoutes);

// Exportação (PDF/Excel)
router.use('/export', exportRoutes);

// Chatbot Exports Histórico
router.use('/chatbot', chatbotRoutes);

// Movimentações de Estoque
router.use('/movimentacao', movimentacaoRoutes);

// Auditoria do sistema (consulta exclusiva do Administrador)
router.use('/auditoria', auditoriaRoutes);

// Notificações do sino do painel (calculadas na hora a partir do banco)
router.use('/notificacoes', notificacaoRoutes);

// RFID (leitura, etiqueta, leitor, movimentação)
router.use('/rfid', rfidRoutes);

export default router;
