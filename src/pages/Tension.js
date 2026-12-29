import React, { useState, useEffect } from 'react';
import { collection, addDoc, query, where, orderBy, getDocs, serverTimestamp, deleteDoc, doc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { useAuth } from '../hooks/useAuth';
import { HospitalSelector } from '../components/HospitalSelector';
import PageHeader from '../components/PageHeader';
import { format } from 'date-fns';

function clasificar(s, d) {
  if (s < 90 || d < 60) return { label: 'Baja', color: 'var(--teal-300)' };
  if (s < 120 && d < 80) return { label: 'Normal', color: 'var(--teal-500)' };
  if (s < 130 && d < 80) return { label: 'Elevada', color: '#f59e0b' };
  if (s < 140 || (d >= 80 && d < 90)) return { label: 'Alta I', color: '#f97316' };
  return { label: 'Alta II', color: '#dc2626' };
}

function LeyendaRangos() {
  const rangos = [
    { label: 'Baja', rango: '< 90 / 60 mmHg', color: 'var(--teal-300)', desc: 'Hipotensión' },
    { label: 'Normal', rango: '< 120 / 80 mmHg', color: 'var(--teal-500)', desc: 'Óptima' },
    { label: 'Elevada', rango: '120–129 / < 80 mmHg', color: '#f59e0b', desc: 'Prehipertensión' },
    { label: 'Alta I', rango: '130–139 / 80–89 mmHg', color: '#f97316', desc: 'Hipertensión grado 1' },
    { label: 'Alta II', rango: '≥ 140 / ≥ 90 mmHg', color: '#dc2626', desc: 'Hipertensión grado 2' },
  ];
  return (
    <div style={{ background: 'white', borderRadius: 14, border: '1px solid var(--teal-100)', padding: '14px 16px' }}>
      <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--teal-700)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Guía de rangos tensionales</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {rangos.map(r => (
          <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: r.color, flexShrink: 0 }} />
            <div style={{ width: 52, flexShrink: 0 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: r.color }}>{r.label}</span>
            </div>
            <div style={{ flex: 1 }}>
              <span style={{ fontSize: 11, color: 'var(--slate-500)' }}>{r.rango}</span>
              <span style={{ fontSize: 11, color: 'var(--slate-400)', marginLeft: 6 }}>· {r.desc}</span>
            </div>
          </div>
        ))}
      </div>
      <p style={{ fontSize: 10, color: 'var(--slate-400)', marginTop: 10, lineHeight: 1.5 }}>
        Sistólica / Diastólica en mmHg. Basado en guías ESC/ESH 2023.
      </p>
    </div>
  );
}

const MOMENTOS = ['Mañana', 'Tarde', 'Noche'];
const FORM_VACIO = { sistolica: '', diastolica: '', frecuencia_cardiaca: '', momento: '', lugar: '', notas: '' };

function media(valores) {
  const validos = valores.map(Number).filter(Number.isFinite);
  return validos.length ? Math.round(validos.reduce((s, v) => s + v, 0) / validos.length) : null;
}

function resumirRegistros(lista) {
  const sistolicas = lista.map(r => Number(r.sistolica)).filter(Number.isFinite);
  const diastolicas = lista.map(r => Number(r.diastolica)).filter(Number.isFinite);
  const pulsos = lista.map(r => Number(r.frecuencia_cardiaca)).filter(v => Number.isFinite(v) && v > 0);
  return {
    total: lista.length,
    sistolicaMedia: media(sistolicas),
    diastolicaMedia: media(diastolicas),
    pulsoMedio: media(pulsos),
    sistolicaMax: sistolicas.length ? Math.max(...sistolicas) : null,
    sistolicaMin: sistolicas.length ? Math.min(...sistolicas) : null,
    diastolicaMax: diastolicas.length ? Math.max(...diastolicas) : null,
    diastolicaMin: diastolicas.length ? Math.min(...diastolicas) : null,
  };
}

function GraficaTension({ registros }) {
  const porDia = registros.reduce((acc, r) => {
    if (!r.fecha) return acc;
    if (!acc[r.fecha]) acc[r.fecha] = { sistolicas: [], diastolicas: [] };
    const s = Number(r.sistolica);
    const d = Number(r.diastolica);
    if (Number.isFinite(s)) acc[r.fecha].sistolicas.push(s);
    if (Number.isFinite(d)) acc[r.fecha].diastolicas.push(d);
    return acc;
  }, {});
  const puntos = Object.keys(porDia).sort().map(fecha => ({
    fecha,
    sistolica: media(porDia[fecha].sistolicas),
    diastolica: media(porDia[fecha].diastolicas),
  })).filter(p => p.sistolica !== null && p.diastolica !== null);
  if (!puntos.length) return null;

  const valores = puntos.flatMap(p => [p.sistolica, p.diastolica]);
  const minimo = Math.max(0, Math.floor((Math.min(...valores) - 10) / 10) * 10);
  const maximo = Math.ceil((Math.max(...valores) + 10) / 10) * 10;
  const rango = Math.max(10, maximo - minimo);
  const x = i => puntos.length === 1 ? 320 : 42 + (i * 556) / (puntos.length - 1);
  const y = v => 178 - ((v - minimo) / rango) * 145;
  const linea = campo => puntos.map((p, i) => `${x(i)},${y(p[campo])}`).join(' ');
  const etiquetas = puntos.length <= 6 ? puntos.map((p, i) => i) : [0, Math.round((puntos.length - 1) / 2), puntos.length - 1];

  return (
    <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--slate-700)' }}>Evolución diaria</p>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 11, color: 'var(--slate-500)' }}>
        <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: '#0d9488', marginRight: 5 }} />Sistólica media</span>
        <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: '#f59e0b', marginRight: 5 }} />Diastólica media</span>
      </div>
      <svg viewBox="0 0 640 215" role="img" aria-label="Gráfica de medias diarias de tensión arterial" style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
        {[0, 1, 2, 3].map(i => {
          const valor = minimo + (rango * i) / 3;
          const yy = y(valor);
          return <g key={i}>
            <line x1="38" y1={yy} x2="602" y2={yy} stroke="#e2e8f0" strokeDasharray="4 4" />
            <text x="30" y={yy + 4} textAnchor="end" fontSize="10" fill="#94a3b8">{Math.round(valor)}</text>
          </g>;
        })}
        <polyline points={linea('sistolica')} fill="none" stroke="#0d9488" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <polyline points={linea('diastolica')} fill="none" stroke="#f59e0b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {puntos.map((p, i) => <g key={p.fecha}>
          <circle cx={x(i)} cy={y(p.sistolica)} r="3.5" fill="#0d9488" />
          <circle cx={x(i)} cy={y(p.diastolica)} r="3.5" fill="#f59e0b" />
        </g>)}
        {etiquetas.map(i => <text key={puntos[i].fecha} x={x(i)} y="202" textAnchor="middle" fontSize="10" fill="#94a3b8">{puntos[i].fecha.slice(5).replace('-', '/')}</text>)}
      </svg>
      <p style={{ fontSize: 10, color: 'var(--slate-400)' }}>Cada punto representa la media de las tomas de ese día. Valores en mmHg.</p>
    </div>
  );
}

function TarjetaResumen({ titulo, resumen }) {
  const dato = (valor, unidad = 'mmHg') => valor === null ? '—' : `${valor} ${unidad}`;
  return (
    <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--slate-700)' }}>{titulo}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        <div>
          <p style={{ fontSize: 10, color: 'var(--slate-400)' }}>Media sistólica</p>
          <p style={{ fontSize: 21, fontWeight: 700, color: 'var(--slate-800)' }}>{dato(resumen.sistolicaMedia)}</p>
        </div>
        <div>
          <p style={{ fontSize: 10, color: 'var(--slate-400)' }}>Media diastólica</p>
          <p style={{ fontSize: 21, fontWeight: 700, color: 'var(--slate-800)' }}>{dato(resumen.diastolicaMedia)}</p>
        </div>
        <div>
          <p style={{ fontSize: 10, color: 'var(--slate-400)' }}>Pulso medio</p>
          <p style={{ fontSize: 17, fontWeight: 600, color: 'var(--slate-700)' }}>{dato(resumen.pulsoMedio, 'lpm')}</p>
        </div>
        <div>
          <p style={{ fontSize: 10, color: 'var(--slate-400)' }}>Tomas incluidas</p>
          <p style={{ fontSize: 17, fontWeight: 600, color: 'var(--slate-700)' }}>{resumen.total}</p>
        </div>
      </div>
      <div style={{ borderTop: '1px solid var(--slate-100)', paddingTop: 9 }}>
        <p style={{ fontSize: 11, color: 'var(--slate-500)', lineHeight: 1.7 }}>
          Sistólica: mín. {dato(resumen.sistolicaMin)} · máx. {dato(resumen.sistolicaMax)}<br />
          Diastólica: mín. {dato(resumen.diastolicaMin)} · máx. {dato(resumen.diastolicaMax)}
        </p>
      </div>
    </div>
  );
}


export default function Tension() {
  const { user } = useAuth();
  const [registros, setRegistros] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [form, setForm] = useState(FORM_VACIO);
  const [filtros, setFiltros] = useState({ anio: '', mes: '', dia: '', momento: '' });
  const [orden, setOrden] = useState('recientes');
  const [mostrarFiltros, setMostrarFiltros] = useState(false);


  async function cargarRegistros() {
    try {
      const q = query(collection(db, 'tension'), where('uid', '==', user.uid), orderBy('timestamp', 'desc'));
      const snap = await getDocs(q);
      setRegistros(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (e) {}
    setLoading(false);
  }

  useEffect(() => { cargarRegistros(); }, []);

  async function guardar(e) {
    e.preventDefault();
    setGuardando(true);
    await addDoc(collection(db, 'tension'), {
      uid: user.uid,
      sistolica: parseInt(form.sistolica),
      diastolica: parseInt(form.diastolica),
      frecuencia_cardiaca: form.frecuencia_cardiaca ? parseInt(form.frecuencia_cardiaca) : null,
      momento: form.momento,
      lugar: form.lugar,
      notas: form.notas,
      timestamp: serverTimestamp(),
      fecha: format(new Date(), 'yyyy-MM-dd'),
      hora: format(new Date(), 'HH:mm'),
    });
    setForm(FORM_VACIO);
    setMostrarForm(false);
    setGuardando(false);
    cargarRegistros();
  }

  async function eliminar(id) {
    if (!window.confirm('¿Eliminar este registro?')) return;
    await deleteDoc(doc(db, 'tension', id));
    cargarRegistros();
  }


  const anios = [...new Set(registros.map(r => (r.fecha || '').slice(0, 4)).filter(Boolean))].sort((a, b) => b.localeCompare(a));
  const meses = [...new Set(registros.map(r => (r.fecha || '').slice(5, 7)).filter(Boolean))].sort();
  const dias = [...new Set(registros.map(r => (r.fecha || '').slice(8, 10)).filter(Boolean))].sort();
  const filtrosActivos = Object.values(filtros).some(Boolean);
  const registrosFiltrados = registros.filter(r => {
    const fecha = r.fecha || '';
    return (!filtros.anio || fecha.slice(0, 4) === filtros.anio)
      && (!filtros.mes || fecha.slice(5, 7) === filtros.mes)
      && (!filtros.dia || fecha.slice(8, 10) === filtros.dia)
      && (!filtros.momento || r.momento === filtros.momento);
  }).sort((a, b) => {
    if (orden === 'antiguos') return (a.fecha || '').localeCompare(b.fecha || '') || (a.hora || '').localeCompare(b.hora || '');
    if (orden === 'sistolicaAlta') return (Number(b.sistolica) || 0) - (Number(a.sistolica) || 0);
    if (orden === 'sistolicaBaja') return (Number(a.sistolica) || 0) - (Number(b.sistolica) || 0);
    if (orden === 'diastolicaAlta') return (Number(b.diastolica) || 0) - (Number(a.diastolica) || 0);
    if (orden === 'diastolicaBaja') return (Number(a.diastolica) || 0) - (Number(b.diastolica) || 0);
    return (b.fecha || '').localeCompare(a.fecha || '') || (b.hora || '').localeCompare(a.hora || '');
  });
  const gruposPorFecha = registrosFiltrados.reduce((grupos, registro) => {
    const fecha = registro.fecha || 'Fecha no disponible';
    if (!grupos[fecha]) grupos[fecha] = [];
    grupos[fecha].push(registro);
    return grupos;
  }, {});
  const fechasAgrupadas = Object.keys(gruposPorFecha).sort((a, b) => {
    if (orden === 'antiguos') return a.localeCompare(b);
    if (orden === 'sistolicaAlta') return Math.max(...gruposPorFecha[b].map(r => Number(r.sistolica) || 0)) - Math.max(...gruposPorFecha[a].map(r => Number(r.sistolica) || 0));
    if (orden === 'sistolicaBaja') return Math.min(...gruposPorFecha[a].map(r => Number(r.sistolica) || 0)) - Math.min(...gruposPorFecha[b].map(r => Number(r.sistolica) || 0));
    if (orden === 'diastolicaAlta') return Math.max(...gruposPorFecha[b].map(r => Number(r.diastolica) || 0)) - Math.max(...gruposPorFecha[a].map(r => Number(r.diastolica) || 0));
    if (orden === 'diastolicaBaja') return Math.min(...gruposPorFecha[a].map(r => Number(r.diastolica) || 0)) - Math.min(...gruposPorFecha[b].map(r => Number(r.diastolica) || 0));
    return b.localeCompare(a);
  });

  const resumenFiltrado = resumirRegistros(registrosFiltrados);
  const mesesConDatos = [...new Set(registros.map(r => (r.fecha || '').slice(0, 7)).filter(v => /^\\d{4}-\\d{2}$/.test(v)))].sort((a, b) => b.localeCompare(a));
  const resumenMesActual = mesesConDatos[0] ? resumirRegistros(registros.filter(r => (r.fecha || '').slice(0, 7) === mesesConDatos[0])) : null;
  const resumenMesAnterior = mesesConDatos[1] ? resumirRegistros(registros.filter(r => (r.fecha || '').slice(0, 7) === mesesConDatos[1])) : null;
  const nombreMes = valor => valor ? new Date(Number(valor.slice(0, 4)), Number(valor.slice(5, 7)) - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }) : '';
  const diferencia = (actual, anterior) => actual === null || anterior === null ? '—' : `${actual - anterior > 0 ? '+' : ''}${actual - anterior} mmHg`;
  const estiloFiltro = { width: '100%', minWidth: 0, padding: '10px 9px', border: '1px solid var(--slate-200)', borderRadius: 8, background: 'white', color: 'var(--slate-700)', fontSize: 12 };

  return (
    <div style={{ paddingBottom: 100 }}>
      <PageHeader title="Tensión arterial" subtitle={`${registros.length} registros totales`} />

      <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <LeyendaRangos />

        <button className="btn-primary" onClick={() => setMostrarForm(!mostrarForm)}>
          {mostrarForm ? 'Cancelar' : '+ Registrar nueva toma'}
        </button>

        {mostrarForm && (
          <form onSubmit={guardar} className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p className="section-header">Nueva toma</p>
            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 12, color: 'var(--slate-400)', display: 'block', marginBottom: 5 }}>Sistólica</label>
                <input className="input-field" type="number" value={form.sistolica}
                  onChange={e => setForm(f => ({ ...f, sistolica: e.target.value }))}
                  placeholder="120" required min="60" max="250" />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 12, color: 'var(--slate-400)', display: 'block', marginBottom: 5 }}>Diastólica</label>
                <input className="input-field" type="number" value={form.diastolica}
                  onChange={e => setForm(f => ({ ...f, diastolica: e.target.value }))}
                  placeholder="80" required min="40" max="150" />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 12, color: 'var(--slate-400)', display: 'block', marginBottom: 5 }}>F. Card.</label>
                <input className="input-field" type="number" value={form.frecuencia_cardiaca}
                  onChange={e => setForm(f => ({ ...f, frecuencia_cardiaca: e.target.value }))}
                  placeholder="70" min="40" max="200" />
              </div>
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--slate-400)', display: 'block', marginBottom: 8 }}>Momento del día</label>
              <div style={{ display: 'flex', gap: 8 }}>
                {MOMENTOS.map(m => (
                  <button type="button" key={m}
                    onClick={() => setForm(f => ({ ...f, momento: m }))}
                    style={{ flex: 1, padding: '10px 4px', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer', transition: 'all 0.15s', border: `1.5px solid ${form.momento === m ? 'var(--teal-500)' : 'var(--slate-200)'}`, background: form.momento === m ? 'var(--teal-500)' : 'white', color: form.momento === m ? 'white' : 'var(--slate-600)' }}>
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--slate-400)', display: 'block', marginBottom: 5 }}>Centro / Hospital</label>
              <HospitalSelector value={form.lugar} onChange={v => setForm(f => ({ ...f, lugar: v }))} />
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--slate-400)', display: 'block', marginBottom: 5 }}>Notas (opcional)</label>
              <textarea className="input-field" value={form.notas}
                onChange={e => setForm(f => ({ ...f, notas: e.target.value }))}
                placeholder="Ej: después de ejercicio, en reposo..." rows={2} style={{ resize: 'none' }} />
            </div>
            <button className="btn-primary" type="submit" disabled={guardando}>
              {guardando ? 'Guardando...' : 'Guardar toma'}
            </button>
          </form>
        )}


        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <p className="section-header">Historial ({registros.length})</p>
          <button type="button" onClick={() => setMostrarFiltros(v => !v)}
            style={{ border: '1px solid var(--teal-100)', background: 'var(--teal-50)', color: 'var(--teal-700)', borderRadius: 8, padding: '7px 10px', fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
            {mostrarFiltros ? 'Ocultar filtros' : 'Filtrar / ordenar'}
          </button>
        </div>

        {!loading && registrosFiltrados.length > 0 && (
          <>
            <TarjetaResumen titulo="Resumen del periodo seleccionado" resumen={resumenFiltrado} />
            <GraficaTension registros={registrosFiltrados} />
          </>
        )}
        {!loading && resumenMesActual && (
          <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--slate-700)' }}>Comparativa mensual</p>
            <p style={{ fontSize: 11, color: 'var(--slate-400)' }}>Último mes con registros frente al mes anterior con datos. Independiente de los filtros del historial.</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <p style={{ fontSize: 11, color: 'var(--slate-500)', textTransform: 'capitalize' }}>{nombreMes(mesesConDatos[0])}</p>
                <p style={{ fontSize: 18, fontWeight: 700, color: 'var(--slate-800)' }}>{resumenMesActual.sistolicaMedia ?? '—'} / {resumenMesActual.diastolicaMedia ?? '—'}</p>
                <p style={{ fontSize: 10, color: 'var(--slate-400)' }}>Media sistólica / diastólica</p>
              </div>
              {resumenMesAnterior && (
                <div>
                  <p style={{ fontSize: 11, color: 'var(--slate-500)', textTransform: 'capitalize' }}>{nombreMes(mesesConDatos[1])}</p>
                  <p style={{ fontSize: 18, fontWeight: 700, color: 'var(--slate-800)' }}>{resumenMesAnterior.sistolicaMedia ?? '—'} / {resumenMesAnterior.diastolicaMedia ?? '—'}</p>
                  <p style={{ fontSize: 10, color: 'var(--slate-400)' }}>Media sistólica / diastólica</p>
                </div>
              )}
            </div>
            {resumenMesAnterior ? (
              <div style={{ borderTop: '1px solid var(--slate-100)', paddingTop: 9, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <p style={{ fontSize: 11, color: 'var(--slate-500)' }}>Variación sistólica: <strong>{diferencia(resumenMesActual.sistolicaMedia, resumenMesAnterior.sistolicaMedia)}</strong></p>
                <p style={{ fontSize: 11, color: 'var(--slate-500)' }}>Variación diastólica: <strong>{diferencia(resumenMesActual.diastolicaMedia, resumenMesAnterior.diastolicaMedia)}</strong></p>
              </div>
            ) : <p style={{ fontSize: 11, color: 'var(--slate-400)' }}>Aún no hay otro mes con registros para comparar.</p>}
            <p style={{ fontSize: 10, color: 'var(--slate-400)' }}>La diferencia es una comparación descriptiva de medias, no una valoración clínica.</p>
          </div>
        )}
        {mostrarFiltros && (
          <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--slate-700)' }}>Filtrar historial</p>
              {filtrosActivos && (
                <button type="button" onClick={() => setFiltros({ anio: '', mes: '', dia: '', momento: '' })}
                  style={{ border: 'none', background: 'none', color: 'var(--teal-600)', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>
                  Limpiar filtros
                </button>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              <label style={{ fontSize: 10, color: 'var(--slate-500)' }}>Año
                <select aria-label="Filtrar por año" value={filtros.anio} onChange={e => setFiltros(f => ({ ...f, anio: e.target.value }))} style={estiloFiltro}>
                  <option value="">Todos</option>
                  {anios.map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label style={{ fontSize: 10, color: 'var(--slate-500)' }}>Mes
                <select aria-label="Filtrar por mes" value={filtros.mes} onChange={e => setFiltros(f => ({ ...f, mes: e.target.value }))} style={estiloFiltro}>
                  <option value="">Todos</option>
                  {meses.map(v => <option key={v} value={v}>{new Date(2000, Number(v) - 1, 1).toLocaleDateString('es-ES', { month: 'long' })}</option>)}
                </select>
              </label>
              <label style={{ fontSize: 10, color: 'var(--slate-500)' }}>Día
                <select aria-label="Filtrar por día" value={filtros.dia} onChange={e => setFiltros(f => ({ ...f, dia: e.target.value }))} style={estiloFiltro}>
                  <option value="">Todos</option>
                  {dias.map(v => <option key={v} value={v}>{Number(v)}</option>)}
                </select>
              </label>
            </div>
            <label style={{ fontSize: 10, color: 'var(--slate-500)' }}>Momento del día
              <select aria-label="Filtrar por momento del día" value={filtros.momento} onChange={e => setFiltros(f => ({ ...f, momento: e.target.value }))} style={estiloFiltro}>
                <option value="">Todos</option>
                {MOMENTOS.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 10, color: 'var(--slate-500)' }}>Ordenar registros
              <select aria-label="Ordenar registros" value={orden} onChange={e => setOrden(e.target.value)} style={estiloFiltro}>
                <option value="recientes">Más recientes primero</option>
                <option value="antiguos">Más antiguos primero</option>
                <option value="sistolicaAlta">Sistólica más alta</option>
                <option value="sistolicaBaja">Sistólica más baja</option>
                <option value="diastolicaAlta">Diastólica más alta</option>
                <option value="diastolicaBaja">Diastólica más baja</option>
              </select>
            </label>
            <p aria-live="polite" style={{ fontSize: 11, color: 'var(--slate-500)' }}>{registrosFiltrados.length} de {registros.length} registros</p>
          </div>
        )}
        {loading && <p style={{ color: 'var(--slate-400)', fontSize: 14, textAlign: 'center', padding: 20 }}>Cargando...</p>}
        {!loading && registros.length === 0 && (
          <div style={{ textAlign: 'center', padding: '32px 20px', color: 'var(--slate-400)' }}>
            <p style={{ fontSize: 15 }}>Sin registros todavía</p>
          </div>
        )}
        {!loading && registros.length > 0 && registrosFiltrados.length === 0 && (
          <p style={{ textAlign: 'center', padding: 16, color: 'var(--slate-400)', fontSize: 13 }}>No hay tomas que coincidan con esos filtros.</p>
        )}
        {!loading && fechasAgrupadas.map(fecha => (
          <div key={fecha} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 2px' }}>
              <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--slate-700)' }}>{fecha}</p>
              <span style={{ fontSize: 11, color: 'var(--slate-400)' }}>{gruposPorFecha[fecha].length} {gruposPorFecha[fecha].length === 1 ? 'toma' : 'tomas'}</span>
            </div>
            {gruposPorFecha[fecha].map(r => {
              const cls = clasificar(r.sistolica, r.diastolica);
              return (
                <div key={r.id} className="card" style={{ padding: '13px 16px', display: 'flex', alignItems: 'center', gap: 12, borderLeft: `3px solid ${cls.color}` }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                      <span style={{ fontSize: 18, fontWeight: 600, color: 'var(--slate-800)' }}>{r.sistolica}/{r.diastolica}</span>
                      <span style={{ fontSize: 12, color: 'var(--slate-400)' }}>mmHg</span>
                      {r.frecuencia_cardiaca && <span style={{ fontSize: 12, color: 'var(--slate-400)' }}>· FC {r.frecuencia_cardiaca}</span>}
                    </div>
                    <p style={{ fontSize: 12, color: 'var(--slate-400)', marginTop: 3 }}>
                      {r.hora}{r.momento ? ` · ${r.momento}` : ''}{r.lugar ? ` · ${r.lugar}` : ''}
                    </p>
                    {r.notas && <p style={{ fontSize: 12, color: 'var(--slate-600)', marginTop: 4, fontStyle: 'italic' }}>{r.notas}</p>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 10, background: cls.color + '20', color: cls.color, border: `1px solid ${cls.color}40` }}>{cls.label}</span>
                    <button onClick={() => eliminar(r.id)} style={{ background: 'none', border: 'none', color: 'var(--slate-300)', cursor: 'pointer', padding: 4 }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ))}

      </div>
    </div>
  );
}
