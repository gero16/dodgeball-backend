const Jugador = require('../models/Jugador');
const Equipo = require('../models/Equipo');
const Evento = require('../models/Evento');
const Estadistica = require('../models/Estadistica');
const { calcularIndices, jugadoresDePartido } = require('../utils/estadisticas');

// Crear nuevo jugador
const crearJugador = async (req, res) => {
  try {
    const { usuario, nombre, apellido, fechaNacimiento, posicion, numeroCamiseta, email, telefono, equipo, activo, foto } = req.body;

    // Si se proporciona un usuario, verificar que existe
    if (usuario) {
      const Usuario = require('../models/Usuario');
      const usuarioExiste = await Usuario.findById(usuario);
      if (!usuarioExiste) {
        return res.status(404).json({
          success: false,
          message: 'Usuario no encontrado'
        });
      }

      // Verificar que no existe ya un jugador para este usuario
      const jugadorExistente = await Jugador.findOne({ usuario });
      if (jugadorExistente) {
        return res.status(400).json({
          success: false,
          message: 'Ya existe un perfil de jugador para este usuario'
        });
      }
    }

    const jugador = new Jugador({
      usuario,
      nombre,
      apellido,
      fechaNacimiento,
      posicion,
      numeroCamiseta,
      email,
      telefono,
      equipo,
      foto: typeof foto === 'string' ? foto.trim() : '',
      activo
    });

    await jugador.save();

    res.status(201).json({
      success: true,
      message: 'Jugador creado exitosamente',
      data: { jugador }
    });

  } catch (error) {
    console.error('Error creando jugador:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Obtener jugador por ID
const obtenerJugador = async (req, res) => {
  try {
    const { id } = req.params;

    const jugador = await Jugador.findById(id)
      .populate('usuario', 'nombre email');

    if (!jugador) {
      return res.status(404).json({
        success: false,
        message: 'Jugador no encontrado'
      });
    }

    res.json({
      success: true,
      data: { jugador }
    });

  } catch (error) {
    console.error('Error obteniendo jugador:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Obtener todos los jugadores
const obtenerJugadores = async (req, res) => {
  try {
    const { activo, equipo, posicion, buscar, limite = 20, pagina = 1 } = req.query;

    let query = {};
    
    if (activo !== undefined) {
      query.activo = activo === 'true';
    }
    
    if (posicion) {
      query.posicion = posicion;
    }

    const textoBusqueda = typeof buscar === 'string' ? buscar.trim() : '';
    if (textoBusqueda) {
      const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const partes = textoBusqueda.split(/\s+/).filter(Boolean).map(escapeRegex);
      query.$and = partes.map((parte) => ({
        $or: [
          { nombre: { $regex: parte, $options: 'i' } },
          { apellido: { $regex: parte, $options: 'i' } }
        ]
      }));
    }

    const skip = (parseInt(pagina) - 1) * parseInt(limite);

    if (equipo) {
      const equipoDoc = await Equipo.findById(equipo).select('jugadores').lean();
      const jugadorIds = (equipoDoc?.jugadores || []).map((j) => j.jugador).filter(Boolean);
      query._id = jugadorIds.length > 0 ? { $in: jugadorIds } : { $in: [] };
    }

    const jugadores = await Jugador.find(query)
      .populate('usuario', 'nombre email')
      .sort({ nombre: 1, apellido: 1 })
      .skip(skip)
      .limit(parseInt(limite))
      .lean();

    const total = await Jugador.countDocuments(query);

    // Obtener equipos (cuadros) a los que pertenece cada jugador
    const jugadorIds = jugadores.map((j) => j._id.toString());
    const equiposDocs = await Equipo.find({
      'jugadores.jugador': { $in: jugadores.map((j) => j._id) },
      activo: true
    })
      .select('nombre tipo jugadores')
      .lean();

    const equiposPorJugador = {};
    for (const eq of equiposDocs) {
      for (const j of eq.jugadores || []) {
        const jid = (j.jugador && j.jugador.toString ? j.jugador.toString() : String(j.jugador));
        if (jid && jugadorIds.includes(jid)) {
          if (!equiposPorJugador[jid]) equiposPorJugador[jid] = [];
          equiposPorJugador[jid].push({ nombre: eq.nombre, tipo: eq.tipo });
        }
      }
    }

    const jugadoresConEquipos = jugadores.map((j) => ({
      ...j,
      equipos: equiposPorJugador[j._id.toString()] || []
    }));

    res.json({
      success: true,
      data: { 
        jugadores: jugadoresConEquipos,
        paginacion: {
          total,
          pagina: parseInt(pagina),
          limite: parseInt(limite),
          paginas: Math.ceil(total / parseInt(limite))
        }
      }
    });

  } catch (error) {
    console.error('Error obteniendo jugadores:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Actualizar estadísticas de un jugador en un partido (usa tabla Estadistica)
const actualizarEstadisticasJugador = async (req, res) => {
  try {
    const { jugadorId, partidoId, equipoId } = req.params;
    const { estadisticas } = req.body;

    const jugador = await Jugador.findById(jugadorId);
    if (!jugador) {
      return res.status(404).json({ success: false, message: 'Jugador no encontrado' });
    }
    const evento = await Evento.findById(partidoId);
    if (!evento) {
      return res.status(404).json({ success: false, message: 'Partido no encontrado' });
    }
    const equipo = await Equipo.findById(equipoId);
    if (!equipo) {
      return res.status(404).json({ success: false, message: 'Equipo no encontrado' });
    }

    const temporada = evento?.datosEspecificos?.liga?.temporada || new Date().getFullYear().toString();
    const update = {
      setsJugados: estadisticas.setsJugados || 1,
      hits: estadisticas.hits || 0,
      quemados: estadisticas.quemados || estadisticas.outs || 0,
      asistencias: estadisticas.asistencias || 0,
      tirosRecibidos: estadisticas.tirosRecibidos || 0,
      hitsRecibidos: estadisticas.hitsRecibidos || 0,
      esquives: estadisticas.esquives || estadisticas.dodges || 0,
      esquivesSinEsfuerzo: estadisticas.esquivesExitosos || estadisticas.dodgesExitosos || 0,
      ponchado: estadisticas.ponchado || 0,
      catchesIntentados: estadisticas.catchesIntentos || 0,
      catches: estadisticas.catches || 0,
      bloqueosIntentados: estadisticas.bloqueosIntentos || 0,
      bloqueos: estadisticas.bloqueos || 0,
      pisoLinea: estadisticas.pisoLinea || 0,
      catchesRecibidos: estadisticas.catchesRecibidos || 0,
      tirosTotales: estadisticas.tirosTotales || 0
    };
    const indices = calcularIndices(update);

    const estadistica = await Estadistica.findOneAndUpdate(
      { jugador: jugadorId, equipo: equipoId, evento: partidoId },
      { $set: { ...update, ...indices, temporada, activo: true } },
      { new: true, upsert: true }
    );

    res.json({
      success: true,
      message: 'Estadísticas actualizadas exitosamente',
      data: { estadistica }
    });
  } catch (error) {
    console.error('Error actualizando estadísticas:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Obtener estadísticas de un jugador (agregadas + desglose por evento/partido)
const obtenerEstadisticasJugador = async (req, res) => {
  try {
    const { jugadorId } = req.params;
    const { equipoId, eventoId } = req.query;
    const { displayName, normalizeName, isMembershipActive } = require('../utils/plantelSync');

    const jugador = await Jugador.findById(jugadorId)
      .populate('usuario', 'nombre email');

    if (!jugador) {
      return res.status(404).json({
        success: false,
        message: 'Jugador no encontrado'
      });
    }

    const emptyStats = () => ({
      setsJugados: 0,
      tirosTotales: 0,
      hits: 0,
      quemados: 0,
      asistencias: 0,
      tirosRecibidos: 0,
      hitsRecibidos: 0,
      esquives: 0,
      esquivesExitosos: 0,
      ponchado: 0,
      catchesIntentados: 0,
      catches: 0,
      bloqueosIntentados: 0,
      bloqueos: 0,
      pisoLinea: 0,
      catchesRecibidos: 0,
      partidosJugados: 0
    });

    const addRowToStats = (target, j) => {
      target.setsJugados += parseInt(j.setsJugados, 10) || 0;
      target.tirosTotales += parseInt(j.tirosTotales, 10) || 0;
      target.hits += parseInt(j.hits, 10) || 0;
      target.quemados += parseInt(j.quemados, 10) || 0;
      target.asistencias += parseInt(j.asistencias, 10) || 0;
      target.tirosRecibidos += parseInt(j.tirosRecibidos, 10) || 0;
      target.hitsRecibidos += parseInt(j.hitsRecibidos, 10) || 0;
      target.esquives += parseInt(j.dodges || j.esquives, 10) || 0;
      target.esquivesExitosos += parseInt(j.esquivesExitosos || j.esquivesSinEsfuerzo, 10) || 0;
      target.ponchado += parseInt(j.ponchado, 10) || 0;
      target.catchesIntentados += parseInt(j.catchesIntentos || j.catchesIntentados, 10) || 0;
      target.catches += parseInt(j.catches, 10) || 0;
      target.bloqueosIntentados += parseInt(j.bloqueosIntentos || j.bloqueosIntentados, 10) || 0;
      target.bloqueos += parseInt(j.bloqueos, 10) || 0;
      target.pisoLinea += parseInt(j.pisoLinea, 10) || 0;
      target.catchesRecibidos += parseInt(j.catchesRecibidos, 10) || 0;
    };

    const match = { jugador: jugadorId, activo: true };
    if (equipoId) match.equipo = equipoId;
    if (eventoId) match.evento = eventoId;

    const agg = await Estadistica.aggregate([
      { $match: match },
      { $group: {
        _id: null,
        setsJugados: { $sum: '$setsJugados' },
        tirosTotales: { $sum: '$tirosTotales' },
        hits: { $sum: '$hits' },
        quemados: { $sum: '$quemados' },
        asistencias: { $sum: '$asistencias' },
        tirosRecibidos: { $sum: '$tirosRecibidos' },
        hitsRecibidos: { $sum: '$hitsRecibidos' },
        esquives: { $sum: '$esquives' },
        esquivesExitosos: { $sum: '$esquivesSinEsfuerzo' },
        ponchado: { $sum: '$ponchado' },
        catchesIntentados: { $sum: '$catchesIntentados' },
        catches: { $sum: '$catches' },
        bloqueosIntentados: { $sum: '$bloqueosIntentados' },
        bloqueos: { $sum: '$bloqueos' },
        catchesRecibidos: { $sum: '$catchesRecibidos' },
        partidosJugados: { $sum: '$partidosJugados' }
      }}
    ]);

    const fromCollection = agg[0] ? {
      ...emptyStats(),
      setsJugados: agg[0].setsJugados || 0,
      tirosTotales: agg[0].tirosTotales || 0,
      hits: agg[0].hits || 0,
      quemados: agg[0].quemados || 0,
      asistencias: agg[0].asistencias || 0,
      tirosRecibidos: agg[0].tirosRecibidos || 0,
      hitsRecibidos: agg[0].hitsRecibidos || 0,
      esquives: agg[0].esquives || 0,
      esquivesExitosos: agg[0].esquivesExitosos || 0,
      ponchado: agg[0].ponchado || 0,
      catchesIntentados: agg[0].catchesIntentados || 0,
      catches: agg[0].catches || 0,
      bloqueosIntentados: agg[0].bloqueosIntentados || 0,
      bloqueos: agg[0].bloqueos || 0,
      catchesRecibidos: agg[0].catchesRecibidos || 0,
      partidosJugados: agg[0].partidosJugados || 0
    } : emptyStats();

    // Desglose desde partidos embebidos en eventos (carga por sets / pegado)
    const nameKey = normalizeName(displayName(jugador));
    const fromEventos = emptyStats();
    const porEventoMap = new Map(); // eventoId -> { ... }

    try {
      const eventosQuery = eventoId
        ? Evento.find({ _id: eventoId }).select('titulo fecha fechaInicio fechaFin imagen datosEspecificos').lean()
        : Evento.find({}).select('titulo fecha fechaInicio fechaFin imagen datosEspecificos').lean();
      const eventos = await eventosQuery;

      for (const ev of eventos || []) {
        const ds = ev?.datosEspecificos || {};
        const partidos = ds.liga?.partidos || ds.campeonato?.partidos || ds.torneo?.partidos || [];
        const evId = String(ev._id);
        let eventoBucket = porEventoMap.get(evId);

        // Mapa fecha (YYYY-MM-DD) → jornada (explícita o derivada por orden de fechas)
        const fechaKey = (f) => {
          if (!f) return '';
          try {
            return String(f).split('T')[0];
          } catch {
            return '';
          }
        };
        const fechasUnicas = [...new Set(
          partidos.map((p) => fechaKey(p.fecha)).filter(Boolean)
        )].sort();
        const jornadaPorFecha = new Map();
        fechasUnicas.forEach((fk, i) => jornadaPorFecha.set(fk, i + 1));
        const resolverJornada = (p) => {
          const n = parseInt(p?.jornada, 10);
          if (Number.isFinite(n) && n >= 1) return n;
          const fk = fechaKey(p?.fecha);
          return fk ? (jornadaPorFecha.get(fk) || null) : null;
        };

        for (const p of partidos) {
          if (p?.estado && p.estado !== 'finalizado') continue;
          const rows = jugadoresDePartido(p);
          const matchedRows = rows.filter((j) => normalizeName(j?.nombreJugador) === nameKey);
          if (!matchedRows.length) continue;

          const partidoStats = emptyStats();
          let lado = null;
          for (const j of matchedRows) {
            addRowToStats(fromEventos, j);
            addRowToStats(partidoStats, j);
            if (!lado && j.equipo) lado = j.equipo === 'visitante' ? 'visitante' : 'local';
          }
          partidoStats.partidosJugados = 1;
          fromEventos.partidosJugados += 1;

          if (!eventoBucket) {
            eventoBucket = {
              eventoId: evId,
              titulo: ev.titulo || 'Evento',
              fechaInicio: ev.fechaInicio || ev.fecha || null,
              fechaFin: ev.fechaFin || null,
              imagen: ev.imagen || '',
              estadisticas: emptyStats(),
              partidos: []
            };
            porEventoMap.set(evId, eventoBucket);
          }

          for (const k of Object.keys(partidoStats)) {
            if (k === 'partidosJugados') {
              eventoBucket.estadisticas.partidosJugados += partidoStats.partidosJugados;
            } else {
              eventoBucket.estadisticas[k] += partidoStats[k] || 0;
            }
          }

          eventoBucket.partidos.push({
            partidoId: p._id ? String(p._id) : null,
            fecha: p.fecha || null,
            hora: p.hora || null,
            jornada: resolverJornada(p),
            equipoLocal: p.equipoLocal || '',
            equipoVisitante: p.equipoVisitante || '',
            golesLocal: p.golesLocal ?? null,
            golesVisitante: p.golesVisitante ?? null,
            estado: p.estado || null,
            lado: lado || null,
            equipoDelJugador: lado === 'visitante'
              ? (p.equipoVisitante || '')
              : (lado === 'local' ? (p.equipoLocal || '') : ''),
            estadisticas: partidoStats
          });
        }

        if (!porEventoMap.has(evId)) {
          const ligaStats = ds.liga?.estadisticasLiga || ds.campeonato?.estadisticasLiga || ds.torneo?.estadisticasLiga || [];
          const matchedLiga = ligaStats.filter((j) => normalizeName(j?.nombreJugador) === nameKey);
          if (matchedLiga.length) {
            const ligaStatsSum = emptyStats();
            for (const j of matchedLiga) {
              addRowToStats(ligaStatsSum, j);
              addRowToStats(fromEventos, j);
            }
            ligaStatsSum.partidosJugados = matchedLiga.reduce((s, j) => s + (parseInt(j.partidosJugados, 10) || 0), 0);
            fromEventos.partidosJugados += ligaStatsSum.partidosJugados;
            porEventoMap.set(evId, {
              eventoId: evId,
              titulo: ev.titulo || 'Evento',
              fechaInicio: ev.fechaInicio || ev.fecha || null,
              fechaFin: ev.fechaFin || null,
              imagen: ev.imagen || '',
              estadisticas: ligaStatsSum,
              partidos: []
            });
          }
        }
      }
    } catch (evErr) {
      console.warn('No se pudieron sumar stats desde eventos:', evErr?.message);
    }

    const volumen = (s) => (s.tirosTotales || 0) + (s.hits || 0) + (s.setsJugados || 0);
    const estadisticas = volumen(fromEventos) > 0
      ? { ...fromEventos, fuente: 'eventos' }
      : { ...fromCollection, fuente: 'estadistica' };

    const porEvento = Array.from(porEventoMap.values())
      .map((ev) => ({
        ...ev,
        estadisticas: { ...ev.estadisticas, ...calcularIndices(ev.estadisticas) },
        partidos: [...ev.partidos].map((p) => ({
          ...p,
          estadisticas: { ...p.estadisticas, ...calcularIndices(p.estadisticas) }
        })).sort((a, b) => {
          const ja = a.jornada || 0;
          const jb = b.jornada || 0;
          if (ja !== jb) return ja - jb;
          const fa = a.fecha ? new Date(a.fecha).getTime() : 0;
          const fb = b.fecha ? new Date(b.fecha).getTime() : 0;
          return fa - fb;
        })
      }))
      .sort((a, b) => {
        const fa = a.fechaInicio ? new Date(a.fechaInicio).getTime() : 0;
        const fb = b.fechaInicio ? new Date(b.fechaInicio).getTime() : 0;
        if (fb !== fa) return fb - fa;
        return String(a.titulo || '').localeCompare(String(b.titulo || ''), 'es');
      });

    const equiposDocs = await Equipo.find({ 'jugadores.jugador': jugadorId, activo: true })
      .select('nombre tipo pais ciudad logo colorPrincipal colorSecundario jugadores')
      .lean();

    const equipos = equiposDocs.map((e) => {
      const row = (e.jugadores || []).find((j) => j.jugador?.toString() === jugadorId);
      return {
        _id: e._id,
        nombre: e.nombre,
        tipo: e.tipo,
        pais: e.pais,
        ciudad: e.ciudad,
        logo: e.logo || '',
        colorPrincipal: e.colorPrincipal || '#000000',
        colorSecundario: e.colorSecundario || '#FFFFFF',
        activo: isMembershipActive(row),
        fechaIngreso: row?.fechaIngreso || null,
        fechaHasta: row?.fechaHasta || null
      };
    });

    res.json({
      success: true,
      data: {
        jugador: {
          id: jugador._id,
          _id: jugador._id,
          nombre: jugador.nombre,
          apellido: jugador.apellido,
          nombreCompleto: displayName(jugador),
          posicion: jugador.posicion,
          numeroCamiseta: jugador.numeroCamiseta || null,
          foto: jugador.foto || '',
          fotoEncuadre: {
            x: Number.isFinite(Number(jugador.fotoEncuadre?.x)) ? Number(jugador.fotoEncuadre.x) : 50,
            y: Number.isFinite(Number(jugador.fotoEncuadre?.y)) ? Number(jugador.fotoEncuadre.y) : 50,
            zoom: Number.isFinite(Number(jugador.fotoEncuadre?.zoom)) ? Number(jugador.fotoEncuadre.zoom) : 1
          },
          activo: jugador.activo !== false,
          usuario: jugador.usuario && typeof jugador.usuario === 'object'
            ? { _id: jugador.usuario._id, nombre: jugador.usuario.nombre, email: jugador.usuario.email }
            : null
        },
        estadisticas: { ...estadisticas, ...calcularIndices(estadisticas) },
        porEvento,
        equipos
      }
    });
  } catch (error) {
    console.error('Error obteniendo estadísticas:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Obtener ranking de jugadores (agregado desde Estadistica)
const obtenerRankingJugadores = async (req, res) => {
  try {
    const { equipoId, eventoId, limite = 10, posicion } = req.query;

    const match = { activo: true };
    if (equipoId) match.equipo = equipoId;
    if (eventoId) match.evento = eventoId;

    const topAgg = await Estadistica.aggregate([
      { $match: match },
      { $group: {
        _id: '$jugador',
        setsJugados: { $sum: '$setsJugados' },
        tirosTotales: { $sum: '$tirosTotales' },
        hits: { $sum: '$hits' },
        quemados: { $sum: '$quemados' },
        asistencias: { $sum: '$asistencias' },
        catchesRecibidos: { $sum: '$catchesRecibidos' },
        bloqueos: { $sum: '$bloqueos' },
        catches: { $sum: '$catches' },
        esquives: { $sum: '$esquives' },
        esquivesSinEsfuerzo: { $sum: '$esquivesSinEsfuerzo' },
        hitsRecibidos: { $sum: '$hitsRecibidos' },
        tirosRecibidos: { $sum: '$tirosRecibidos' }
      }}
    ]);

    const rankeados = topAgg
      .map((r) => ({ ...r, ...calcularIndices(r) }))
      .sort((a, b) => (b.indicePoder - a.indicePoder) || ((b.hits || 0) - (a.hits || 0)))
      .slice(0, parseInt(limite) || 10);

    const jugadorIds = rankeados.map((r) => r._id).filter(Boolean);
    if (jugadorIds.length === 0) {
      return res.json({ success: true, data: { jugadores: [] } });
    }

    let jugadorQuery = { _id: { $in: jugadorIds }, activo: true };
    if (posicion) jugadorQuery.posicion = posicion;

    const jugadores = await Jugador.find(jugadorQuery)
      .populate('usuario', 'nombre email')
      .lean();

    const ordenMap = new Map(rankeados.map((r, i) => [r._id.toString(), { orden: i, indices: r }]));
    const jugadoresOrdenados = jugadores
      .map((j) => {
        const meta = ordenMap.get(j._id.toString());
        return {
          ...j,
          indiceAtaque: meta?.indices?.indiceAtaque || 0,
          indiceDefensa: meta?.indices?.indiceDefensa || 0,
          indicePoder: meta?.indices?.indicePoder || 0
        };
      })
      .sort((a, b) => (ordenMap.get(a._id.toString())?.orden ?? 999) - (ordenMap.get(b._id.toString())?.orden ?? 999));

    res.json({
      success: true,
      data: { jugadores: jugadoresOrdenados }
    });
  } catch (error) {
    console.error('Error obteniendo ranking:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Obtener equipos de un jugador
const obtenerEquiposJugador = async (req, res) => {
  try {
    const { id } = req.params;
    const { historial } = req.query;
    const { isMembershipActive } = require('../utils/plantelSync');

    const equipos = await Equipo.find({
      'jugadores.jugador': id,
      activo: true
    })
      .select('nombre tipo ciudad logo colorPrincipal colorSecundario jugadores')
      .lean();

    const equiposConDetalle = [];
    for (const eq of equipos) {
      const entradas = (eq.jugadores || []).filter((j) => j.jugador?.toString() === id);
      for (const entrada of entradas) {
        const activa = isMembershipActive(entrada);
        if (!historial && !activa) continue;
        equiposConDetalle.push({
          _id: eq._id,
          nombre: eq.nombre,
          tipo: eq.tipo,
          ciudad: eq.ciudad,
          logo: eq.logo,
          colorPrincipal: eq.colorPrincipal || '#000000',
          colorSecundario: eq.colorSecundario || '#FFFFFF',
          numeroCamiseta: entrada?.numeroCamiseta,
          posicion: entrada?.posicion,
          activo: activa,
          fechaIngreso: entrada?.fechaIngreso || null,
          fechaHasta: entrada?.fechaHasta || null
        });
      }
    }

    res.json({
      success: true,
      data: { equipos: equiposConDetalle }
    });
  } catch (error) {
    console.error('Error obteniendo equipos del jugador:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Agregar jugador a un equipo
const agregarJugadorAEquipo = async (req, res) => {
  try {
    const { jugadorId, equipoId } = req.params;
    const { numeroCamiseta, posicion } = req.body;

    const jugador = await Jugador.findById(jugadorId);
    if (!jugador) {
      return res.status(404).json({
        success: false,
        message: 'Jugador no encontrado'
      });
    }

    const equipo = await Equipo.findById(equipoId);
    if (!equipo) {
      return res.status(404).json({
        success: false,
        message: 'Equipo no encontrado'
      });
    }

    // Verificar membresía activa; si estaba dada de baja, reactivar
    const { isMembershipActive, mirrorJugadorNameIntoPlantel, uniquePlantelNames, propagatePlantelNombresToEventos } = require('../utils/plantelSync');
    const ahora = new Date();
    const yaEnEquipo = (equipo.jugadores || []).find(
      (j) => j.jugador && j.jugador.toString() === jugadorId
    );

    if (yaEnEquipo && isMembershipActive(yaEnEquipo, ahora)) {
      return res.status(400).json({
        success: false,
        message: 'El jugador ya está en este equipo'
      });
    }

    if (yaEnEquipo) {
      yaEnEquipo.activo = true;
      yaEnEquipo.fechaIngreso = ahora;
      yaEnEquipo.fechaHasta = null;
      yaEnEquipo.numeroCamiseta = numeroCamiseta || yaEnEquipo.numeroCamiseta || null;
      yaEnEquipo.posicion = posicion || yaEnEquipo.posicion || jugador.posicion;
      equipo.markModified('jugadores');
    } else {
      equipo.jugadores.push({
        jugador: jugadorId,
        numeroCamiseta: numeroCamiseta || null,
        posicion: posicion || jugador.posicion,
        fechaIngreso: ahora,
        fechaHasta: null,
        activo: true
      });
    }

    // Espejo aditivo en plantelNombres (compat UI / eventos)
    await mirrorJugadorNameIntoPlantel(equipo, jugador);
    await equipo.save();

    // Propagar nombre a planteles de eventos (unión, no replace)
    try {
      await propagatePlantelNombresToEventos(equipo);
    } catch (propErr) {
      console.warn('No se pudo propagar jugador a eventos:', propErr?.message);
      try {
      const Evento = require('../models/Evento');
      const name = `${jugador.nombre || ''} ${jugador.apellido || ''}`.trim();
      const clubKey = (equipo.nombre || '')
        .toString()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
      const eventos = await Evento.find({}).select('datosEspecificos');
      for (const ev of eventos) {
        if (!ev.datosEspecificos) continue;
        const ds = ev.datosEspecificos;
        const tipo = ds.liga ? 'liga' : ds.campeonato ? 'campeonato' : ds.torneo ? 'torneo' : null;
        if (!tipo || !Array.isArray(ds[tipo]?.equipos)) continue;
        let changed = false;
        ds[tipo].equipos = ds[tipo].equipos.map((eq) => {
          const n = (eq?.nombre || '')
            .toString()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
          if (n !== clubKey) return eq;
          changed = true;
          const base = (eq && typeof eq.toObject === 'function') ? eq.toObject() : { ...eq };
          return {
            ...base,
            plantelNombres: uniquePlantelNames([
              ...(Array.isArray(base.plantelNombres) ? base.plantelNombres : []),
              name
            ])
          };
        });
        if (changed) {
          ev.markModified('datosEspecificos');
          await ev.save();
        }
      }
      } catch (_) { /* ignore */ }
    }

    res.json({
      success: true,
      message: 'Jugador agregado al equipo exitosamente',
      data: { equipo }
    });

  } catch (error) {
    console.error('Error agregando jugador al equipo:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Subir foto del jugador a Cloudinary (carpeta dodgeball/jugadores) y guardarla
const subirFotoJugador = async (req, res) => {
  try {
    const { id } = req.params;
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Tenés que elegir una imagen'
      });
    }

    const foto = (req.file.path || req.file.secure_url || req.file.url || '').toString().trim();
    if (!foto) {
      return res.status(500).json({
        success: false,
        message: 'No se obtuvo la URL de Cloudinary'
      });
    }

    const jugador = await Jugador.findByIdAndUpdate(
      id,
      { foto, fotoEncuadre: { x: 50, y: 50, zoom: 1 } },
      { new: true, runValidators: true }
    );

    if (!jugador) {
      return res.status(404).json({
        success: false,
        message: 'Jugador no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Foto actualizada',
      data: { jugador, foto }
    });
  } catch (error) {
    console.error('Error subiendo foto del jugador:', error);
    res.status(500).json({
      success: false,
      message: 'No se pudo subir la foto'
    });
  }
};

// Actualizar jugador
const actualizarJugador = async (req, res) => {
  try {
    const { id } = req.params;
    const { nombre, apellido, posicion, numeroCamiseta, activo, foto, fotoEncuadre, usuario } = req.body;

    let cambioUsuario;
    if (usuario !== undefined) {
      if (usuario === null || usuario === '') {
        cambioUsuario = { usuario: null };
      } else {
        const Usuario = require('../models/Usuario');
        const usuarioExiste = await Usuario.findById(usuario).select('_id');
        if (!usuarioExiste) {
          return res.status(404).json({
            success: false,
            message: 'Usuario no encontrado'
          });
        }
        const ocupado = await Jugador.findOne({ usuario, _id: { $ne: id } }).select('nombre apellido');
        if (ocupado) {
          return res.status(400).json({
            success: false,
            message: `Ese usuario ya está asociado a ${[ocupado.nombre, ocupado.apellido].filter(Boolean).join(' ')}`
          });
        }
        cambioUsuario = { usuario };
      }
    }

    const encuadre = fotoEncuadre && typeof fotoEncuadre === 'object'
      ? {
          x: Math.min(100, Math.max(0, Number(fotoEncuadre.x) || 0)),
          y: Math.min(100, Math.max(0, Number(fotoEncuadre.y) || 0)),
          zoom: Math.min(4, Math.max(1, Number(fotoEncuadre.zoom) || 1))
        }
      : null;

    const jugador = await Jugador.findByIdAndUpdate(
      id,
      {
        ...(nombre !== undefined && { nombre: String(nombre).trim() }),
        ...(apellido !== undefined && { apellido: String(apellido).trim() }),
        ...(posicion !== undefined && { posicion }),
        ...(numeroCamiseta !== undefined && { numeroCamiseta: numeroCamiseta || null }),
        ...(foto !== undefined && { foto: String(foto || '').trim() }),
        ...(encuadre && { fotoEncuadre: encuadre }),
        ...(cambioUsuario || {}),
        ...(activo !== undefined && { activo: activo !== false })
      },
      { new: true, runValidators: true }
    )
      .populate('usuario', 'nombre email');

    if (!jugador) {
      return res.status(404).json({
        success: false,
        message: 'Jugador no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Jugador actualizado exitosamente',
      data: { jugador }
    });
  } catch (error) {
    console.error('Error actualizando jugador:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Jugador asociado al usuario con sesión iniciada: los handlers de abajo
// reutilizan los del admin con el id resuelto desde el token.
const CAMPOS_EDITABLES_PROPIOS = ['foto', 'fotoEncuadre', 'numeroCamiseta', 'posicion'];

const conMiJugador = (handler, paramName) => async (req, res) => {
  try {
    const jugador = await Jugador.findOne({ usuario: req.usuario._id, activo: { $ne: false } }).select('_id');
    if (!jugador) {
      return res.status(404).json({
        success: false,
        code: 'SIN_JUGADOR',
        message: 'Tu cuenta todavía no está asociada a un jugador'
      });
    }
    req.params[paramName] = String(jugador._id);
    return handler(req, res);
  } catch (error) {
    console.error('Error resolviendo el jugador del usuario:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

const obtenerMiJugador = conMiJugador(obtenerEstadisticasJugador, 'jugadorId');

const subirMiFoto = conMiJugador(subirFotoJugador, 'id');

const actualizarMiJugador = conMiJugador((req, res) => {
  const permitido = {};
  for (const campo of CAMPOS_EDITABLES_PROPIOS) {
    if (req.body[campo] !== undefined) permitido[campo] = req.body[campo];
  }
  req.body = permitido;
  return actualizarJugador(req, res);
}, 'id');

// Eliminar jugador (soft delete - desactivar)
const eliminarJugador = async (req, res) => {
  try {
    const { id } = req.params;

    const jugador = await Jugador.findByIdAndUpdate(
      id,
      { activo: false },
      { new: true }
    );

    if (!jugador) {
      return res.status(404).json({
        success: false,
        message: 'Jugador no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Jugador desactivado exitosamente',
      data: { jugador }
    });
  } catch (error) {
    console.error('Error eliminando jugador:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

// Remover jugador de un equipo
const removerJugadorDeEquipo = async (req, res) => {
  try {
    const { jugadorId, equipoId } = req.params;

    const equipo = await Equipo.findById(equipoId);
    if (!equipo) {
      return res.status(404).json({
        success: false,
        message: 'Equipo no encontrado'
      });
    }

    const jugador = await Jugador.findById(jugadorId);
    const { removeJugadorNameFromPlantel, isMembershipActive, propagatePlantelNombresToEventos } = require('../utils/plantelSync');

    // Baja con fecha (historial), no borrado duro
    const now = new Date();
    let found = false;
    for (const row of equipo.jugadores || []) {
      if (row.jugador.toString() !== jugadorId) continue;
      if (!isMembershipActive(row, now)) continue;
      row.activo = false;
      row.fechaHasta = now;
      found = true;
    }
    if (!found) {
      // Compat: si no hay fila activa, quitar restos
      equipo.jugadores = (equipo.jugadores || []).filter(
        (j) => j.jugador.toString() !== jugadorId
      );
    }

    if (jugador) {
      await removeJugadorNameFromPlantel(equipo, jugador);
    }
    equipo.markModified('jugadores');
    await equipo.save();
    try {
      await propagatePlantelNombresToEventos(equipo);
    } catch (e) {
      console.warn('No se pudo propagar plantel tras baja:', e?.message);
    }

    res.json({
      success: true,
      message: 'Jugador removido del equipo exitosamente',
      data: { equipo }
    });

  } catch (error) {
    console.error('Error removiendo jugador del equipo:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

/** POST transferir con fecha (cierra origen, abre destino, historial). */
const transferirJugadorController = async (req, res) => {
  try {
    const { jugadorId } = req.params;
    const {
      haciaEquipoId,
      desdeEquipoId,
      fecha,
      motivo,
      numeroCamiseta,
      posicion
    } = req.body || {};

    if (!haciaEquipoId) {
      return res.status(400).json({
        success: false,
        message: 'haciaEquipoId es requerido'
      });
    }

    const { transferirJugador } = require('../utils/plantelSync');
    const result = await transferirJugador({
      jugadorId,
      haciaEquipoId,
      desdeEquipoId: desdeEquipoId || null,
      fecha: fecha || new Date(),
      motivo: motivo || '',
      creadoPor: req.usuario?._id || null,
      numeroCamiseta: numeroCamiseta ?? null,
      posicion: posicion || null
    });

    res.json({
      success: true,
      message: 'Transferencia registrada',
      data: result
    });
  } catch (error) {
    console.error('Error en transferencia:', error);
    const status = error.statusCode || 500;
    res.status(status).json({
      success: false,
      message: error.message || 'Error interno del servidor'
    });
  }
};

const listarTransferenciasJugador = async (req, res) => {
  try {
    const { jugadorId } = req.params;
    const Transferencia = require('../models/Transferencia');
    const rows = await Transferencia.find({ jugador: jugadorId })
      .sort({ fecha: -1 })
      .populate('desdeEquipo', 'nombre')
      .populate('haciaEquipo', 'nombre')
      .populate('jugador', 'nombre apellido')
      .lean();

    res.json({
      success: true,
      data: { transferencias: rows }
    });
  } catch (error) {
    console.error('Error listando transferencias:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

const listarTransferencias = async (req, res) => {
  try {
    const Transferencia = require('../models/Transferencia');
    const limite = Math.min(parseInt(req.query.limite, 10) || 50, 200);
    const rows = await Transferencia.find({})
      .sort({ fecha: -1 })
      .limit(limite)
      .populate('desdeEquipo', 'nombre')
      .populate('haciaEquipo', 'nombre')
      .populate('jugador', 'nombre apellido')
      .lean();

    res.json({
      success: true,
      data: { transferencias: rows }
    });
  } catch (error) {
    console.error('Error listando transferencias:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno del servidor'
    });
  }
};

module.exports = {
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
};
