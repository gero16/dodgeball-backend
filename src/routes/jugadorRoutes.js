const express = require('express');
const router = express.Router();
const { auth, adminAuth } = require('../middleware/auth');
const { upload, handleUploadError } = require('../middleware/upload');
const {
  crearJugador,
  obtenerJugador,
  obtenerJugadores,
  subirFotoJugador,
  actualizarJugador,
  obtenerMiJugador,
  subirMiFoto,
  actualizarMiJugador,
  eliminarJugador,
  obtenerEquiposJugador,
  actualizarEstadisticasJugador,
  obtenerEstadisticasJugador,
  obtenerRankingJugadores,
  agregarJugadorAEquipo,
  removerJugadorDeEquipo,
  transferirJugadorController,
  listarTransferenciasJugador,
  listarTransferencias
} = require('../controllers/jugadorController');

// Jugador del usuario con sesión iniciada (antes de '/:id' para que "yo" no se tome como id)
router.get('/yo', auth, obtenerMiJugador);
router.put('/yo', auth, actualizarMiJugador);
router.post('/yo/foto', auth, upload.single('foto'), handleUploadError, subirMiFoto);

// Rutas públicas (lectura)
router.get('/', obtenerJugadores);
router.get('/ranking/lista', obtenerRankingJugadores);
router.get('/transferencias', listarTransferencias);
router.get('/:id/equipos', obtenerEquiposJugador);
router.get('/:jugadorId/transferencias', listarTransferenciasJugador);
router.get('/:id', obtenerJugador);
router.get('/:jugadorId/estadisticas', obtenerEstadisticasJugador);

// Rutas protegidas (admin)
router.post('/', adminAuth, crearJugador);
router.post('/:id/foto', adminAuth, upload.single('foto'), handleUploadError, subirFotoJugador);
router.put('/:id', adminAuth, actualizarJugador);
router.delete('/:id', adminAuth, eliminarJugador);
router.put('/:jugadorId/partido/:partidoId/equipo/:equipoId/estadisticas', adminAuth, actualizarEstadisticasJugador);
router.post('/:jugadorId/equipos/:equipoId', adminAuth, agregarJugadorAEquipo);
router.delete('/:jugadorId/equipos/:equipoId', adminAuth, removerJugadorDeEquipo);
router.post('/:jugadorId/transferencias', adminAuth, transferirJugadorController);

module.exports = router;
