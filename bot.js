const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const { Low, JSONFile } = require('lowdb');
const moment = require('moment');
const fs = require('fs').promises;
moment.locale('es');

// Inicializar DB
let db;
const initDb = async () => {
    const adapter = new JSONFile('db.json');
    db = new Low(adapter);
    await db.read();
    db.data ||= { tareas: [], citas: [], materias: {} };
    await db.write();
};

const client = new Client({
    authStrategy: new LocalAuth({ clientId: "bot-personal" }),
    puppeteer: { 
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--single-process',
            '--disable-gpu'
        ]
    }
});

client.on('qr', async (qr) => {
    console.log('🚀 ESCANEA ESTE QR:');
    qrcode.generate(qr, { small: true });
    await fs.writeFile('qr.txt', qr);
});

client.on('ready', async () => {
    console.log('¡BOT ACTIVO! 🔥');
    await initDb();
    // Recordatorio cada mañana
    setInterval(async () => {
        if (moment().format('HH:mm') === '08:00') {
            await enviarRecordatorioDiario();
        }
    }, 60000);
});

client.on('disconnected', (reason) => {
    console.log('Desconectado:', reason);
    setTimeout(() => client.initialize(), 5000);
});

const yo = "507XXXXXXXX@c.us"; // <<<< CAMBIA POR TU NÚMERO (ej: 50761234567@c.us)

async function enviarRecordatorioDiario() {
    const hoy = moment().format('YYYY-MM-DD');
    const citas = db.data.citas.filter(c => c.fecha === hoy);
    const tareas = db.data.tareas.filter(t => !t.completada && t.fecha === hoy);
    let mensaje = `☀️ *BUENOS DÍAS!* ${moment().format('DD [de] MMMM')}\n\n`;
    if (citas.length || tareas.length) {
        if (citas.length) {
            mensaje += "🔔 CITAS:\n";
            citas.forEach(c => mensaje += `• ${c.hora} ${c.titulo}\n`);
        }
        if (tareas.length) {
            mensaje += "\n✅ TAREAS:\n";
            tareas.forEach(t => mensaje += `• ${t.texto}\n`);
        }
    } else {
        mensaje += "¡Día libre! 🎉";
    }
    await client.sendMessage(yo, mensaje);
}

client.on('message', async msg => {
    if (!db) await initDb();
    const texto = msg.body.toLowerCase().trim();
    const desde = msg.from;

    if (texto === '!agenda') {
        const hoy = moment().format('YYYY-MM-DD');
        const citasHoy = db.data.citas.filter(c => c.fecha === hoy);
        const tareasHoy = db.data.tareas.filter(t => !t.completada && t.fecha === hoy);
        let resp = `📅 *HOY:* ${moment().format('DD [de] MMMM')}\n\n`;
        if (citasHoy.length || tareasHoy.length) {
            if (citasHoy.length) resp += "🔔 CITAS:\n" + citasHoy.map(c => `• ${c.hora} ${c.titulo}`).join('\n') + '\n';
            if (tareasHoy.length) resp += "✅ TAREAS:\n" + tareasHoy.map(t => `• ${t.texto}`).join('\n');
        } else {
            resp += "¡Libre! 🏖️";
        }
        msg.reply(resp);
        return;
    }

    if (desde !== yo) return;

    if (texto.startsWith('!tarea ')) {
        const tarea = msg.body.slice(7).trim();
        db.data.tareas.push({ texto: tarea, completada: false, fecha: moment().format('YYYY-MM-DD') });
        await db.write();
        msg.reply(`✅ Agregada: ${tarea}`);
    }

    if (texto === '!tareas') {
        const pendientes = db.data.tareas.filter(t => !t.completada);
        let resp = pendientes.length ? "✅ PENDIENTES:\n" + pendientes.map((t, i) => `${i+1}. ${t.texto}`).join('\n') : "¡Ninguna! 🎉";
        msg.reply(resp);
    }

    if (texto.startsWith('!hecho ')) {
        const num = parseInt(texto.split(' ')[1]) - 1;
        if (db.data.tareas[num]) {
            db.data.tareas[num].completada = true;
            await db.write();
            msg.reply(`✅ Hecha: ${db.data.tareas[num].texto}`);
        }
    }

    if (texto.startsWith('!cita ')) {
        const [titulo, fechaHora] = msg.body.slice(6).trim().split('|');
        const [fecha, hora] = (fechaHora || '').trim().split(' ') || [moment().format('YYYY-MM-DD'), '09:00'];
        db.data.citas.push({ titulo: titulo.trim(), fecha, hora });
        await db.write();
        msg.reply(`🔔 Agendada: ${titulo.trim()} el ${fecha} a las ${hora}`);
    }

    if (texto.startsWith('!nota ')) {
        const [materia, notaTexto] = msg.body.slice(6).trim().split('|');
        const materiaName = materia.trim();
        const nota = (notaTexto || '').trim() || 'Nota sin texto';
        if (!db.data.materias[materiaName]) db.data.materias[materiaName] = [];
        let mediaData = null, mimetype = null;
        if (msg.hasMedia) {
            const media = await msg.downloadMedia();
            mediaData = media.data;
            mimetype = media.mimetype;
        }
        db.data.materias[materiaName].push({ fecha: moment().format('YYYY-MM-DD HH:mm'), nota, media: mediaData, mimetype });
        await db.write();
        msg.reply(`📝 Guardada en ${materiaName}${mediaData ? ' (con media)' : ''}`);
    }

    if (texto.startsWith('!ver ')) {
        const materia = texto.slice(5).trim();
        if (db.data.materias[materia]) {
            let resp = `📚 *${materia}* (${db.data.materias[materia].length} notas)\n\n`;
            db.data.materias[materia].forEach(async (n, i) => {
                resp += `${i+1}. [${n.fecha}] ${n.nota}\n`;
                if (n.media) {
                    const media = new MessageMedia(n.mimetype || 'image/jpeg', n.media);
                    await client.sendMessage(yo, media, { caption: `${i+1}. ${n.nota}` });
                }
            });
            msg.reply(resp);
        } else {
            msg.reply(`No hay notas en "${materia}"`);
        }
    }

    if (texto === '!materias') {
        const mats = Object.keys(db.data.materias);
        let resp = mats.length ? "📖 MATERIAS:\n" + mats.map(m => `• ${m} (${db.data.materias[m].length})`).join('\n') : "No hay materias.";
        msg.reply(resp);
    }

    if (texto.startsWith('!enviar ')) {
        const [num, msgText] = msg.body.slice(8).trim().split('|');
        const numero = num.trim().replace(/[^\d]/g, '') + '@c.us';
        if (msgText) {
            await client.sendMessage(numero, msgText.trim());
            msg.reply(`✅ Enviado a ${num.trim()}`);
        }
    }

    if (texto === '!ayuda') {
        msg.reply(`🤖 COMANDOS:\n!agenda\n!tarea [texto]\n!tareas\n!hecho [num]\n!cita [titulo] | [fecha hora]\n!nota [materia] | [texto] (con foto)\n!ver [materia]\n!materias\n!enviar [num] | [msg]`);
    }
});

client.initialize();

process.on('SIGTERM', () => {
    client.destroy();
    process.exit(0);
});

console.log('Iniciando bot...');
