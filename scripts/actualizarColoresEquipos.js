/**
 * Actualiza colorPrincipal / colorSecundario de cada club según su logo.
 * Uso: node scripts/actualizarColoresEquipos.js
 */
require('dotenv').config();
const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);
const mongoose = require('mongoose');
const dnsPromises = dns.promises;

const COLORES = {
  'La NeoFarafa': { colorPrincipal: '#111827', colorSecundario: '#F27405' },
  Astados: { colorPrincipal: '#3D2756', colorSecundario: '#A855F7' },
  Bumba: { colorPrincipal: '#9B1C1C', colorSecundario: '#5EB0D1' },
  'The Catchers': { colorPrincipal: '#DC2626', colorSecundario: '#111111' },
  'The Dodgeball Monkeys': { colorPrincipal: '#1C1218', colorSecundario: '#F59E0B' },
  Chile: { colorPrincipal: '#D91717', colorSecundario: '#302E9E' },
  Mexico: { colorPrincipal: '#166534', colorSecundario: '#FACC15' },
  Uruguay: { colorPrincipal: '#1D4ED8', colorSecundario: '#7ABFE0' }
};

const connect = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URL);
    return;
  } catch (err) {
    console.warn('SRV falló, intento con hosts directos…', err.code || err.message);
  }

  const srv = await dnsPromises.resolveSrv('_mongodb._tcp.cluster0.onw6d.mongodb.net');
  const txt = await dnsPromises.resolveTxt('cluster0.onw6d.mongodb.net');
  const opts = Object.fromEntries(
    String(txt?.[0]?.[0] || '')
      .split('&')
      .map((p) => p.split('='))
      .filter((p) => p.length === 2)
  );
  const hosts = srv.map((r) => `${r.name}:${r.port}`).join(',');
  const user = encodeURIComponent('usuario_node');
  const pass = encodeURIComponent('usuario_node');
  const uri = `mongodb://${user}:${pass}@${hosts}/dodgeball?ssl=true&authSource=${opts.authSource || 'admin'}&replicaSet=${opts.replicaSet || ''}&retryWrites=true&w=majority`;
  await mongoose.connect(uri);
};

(async () => {
  await connect();
  const Equipo = mongoose.model('Equipo', new mongoose.Schema({}, { strict: false }), 'equipos');

  for (const [nombre, cols] of Object.entries(COLORES)) {
    const r = await Equipo.updateOne({ nombre }, { $set: cols });
    console.log(
      `${nombre}: matched=${r.matchedCount} modified=${r.modifiedCount} → ${cols.colorPrincipal} / ${cols.colorSecundario}`
    );
  }

  console.log('--- estado actual ---');
  const all = await Equipo.find({}, { nombre: 1, colorPrincipal: 1, colorSecundario: 1, logo: 1 }).lean();
  for (const e of all) {
    console.log(`${e.nombre}: ${e.colorPrincipal} / ${e.colorSecundario}${e.logo ? '' : ' (sin logo)'}`);
  }

  await mongoose.disconnect();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
