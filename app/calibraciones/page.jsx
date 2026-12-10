'use client';
import { useEffect, useState } from 'react';
import { api, today, rangeClass } from '../../lib/client';

export default function Operador() {
  const [step, setStep] = useState(1);
  const [progs, setProgs] = useState([]);
  const [pf, setPf] = useState({ fecha: today(), turno: 'Turno 1', linea_id: '', formato_id: '' });
  const [lineas, setLineas] = useState([]);
  const [formatos, setFormatos] = useState([]);
  const [sel, setSel] = useState('');
  const [data, setData] = useState(null); // {programa,calibracion,pesometros,configs}
  const [dg, setDg] = useState({ controlador_id: '', peso_objetivo: '', peso_min: '', peso_max: '' });
  const [controladores, setControladores] = useState([]);
  const [selPesom, setSelPesom] = useState(null);
  const [cfg, setCfg] = useState(null); // {configs,muestreos} del pesómetro
  const [conf, setConf] = useState({ vibrado_fino: '', vibrado_rapido: '', fusion_auto: '' });
  const [muestras, setMuestras] = useState(Array(10).fill(''));
  const [cardSel, setCardSel] = useState(null); // config seleccionada (id)
  const [formOpen, setFormOpen] = useState(false); // formulario de nueva configuración
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);

  const loadProgs = () => api('/api/programas').then(setProgs).catch((e) => setErr(e.message));

  useEffect(() => {
    loadProgs();
    api('/api/masters/lineas').then(setLineas).catch(() => {});
    api('/api/masters/formatos').then(setFormatos).catch(() => {});
    api('/api/masters/controladores').then(setControladores).catch(() => {});
  }, []);

  useEffect(() => {
    if (sel) {
      api('/api/calibraciones?programa_id=' + sel).then((d) => {
        setData(d);
        if (d.calibracion) setDg({
          controlador_id: d.calibracion.controlador_id || '',
          peso_objetivo: d.calibracion.peso_objetivo ?? '', peso_min: d.calibracion.peso_min ?? '', peso_max: d.calibracion.peso_max ?? '',
        });
        setStep(d.calibracion ? 3 : 2);
      }).catch((e) => setErr(e.message));
    } else { setData(null); setSelPesom(null); setCfg(null); setStep(1); }
  }, [sel]);

  // Paso 1: el operador define fecha, turno, línea y formato (datos que antes llenaba el jefe).
  // Si la combinación ya existe se reabre el programa; si no, se crea.
  const abrirPrograma = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true);
    try {
      const p = await api('/api/programas', { method: 'POST', body: pf });
      if (String(p.id) === sel) {
        // mismo programa: forzar recarga de sus datos
        const d = await api('/api/calibraciones?programa_id=' + p.id);
        setData(d);
        if (d.calibracion) setDg({
          controlador_id: d.calibracion.controlador_id || '',
          peso_objetivo: d.calibracion.peso_objetivo ?? '', peso_min: d.calibracion.peso_min ?? '', peso_max: d.calibracion.peso_max ?? '',
        });
        setStep(d.calibracion ? 3 : 2);
      } else {
        setSel(String(p.id));
      }
      setOk(p.created ? 'Programa de producción registrado ✓' : 'Programa abierto ✓');
      await loadProgs();
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  const cargarPrograma = (p) => {
    setOk(''); setErr('');
    setPf({
      fecha: String(p.fecha).slice(0, 10), turno: p.turno,
      linea_id: String(p.linea_id), formato_id: String(p.formato_id),
    });
    setSel(String(p.id));
  };

  const gc = (pid) => data?.configs?.find((c) => c.pesometro_id === pid);
  const lastOf = (pid) => {
    const list = (data?.configs || []).filter((x) => x.pesometro_id === pid);
    return list[list.length - 1];
  };

  const saveDG = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true);
    try {
      await api('/api/calibraciones', { method: 'POST', body: { programa_id: parseInt(sel), ...dg } });
      setOk('Datos generales guardados ✓');
      const d = await api('/api/calibraciones?programa_id=' + sel);
      setData(d); setStep(3);
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  // Fase 1: abrir un pesómetro. Sin configuraciones → formulario directo.
  const openPesometro = async (pid) => {
    if (!pid || !data?.calibracion) return;
    setErr(''); setOk('');
    setSelPesom(pid); setCardSel(null); setFormOpen(false);
    setMuestras(Array(10).fill(''));
    setConf({ vibrado_fino: '', vibrado_rapido: '', fusion_auto: '' });
    try {
      const c = await api(`/api/configs/${data.calibracion.id}?pesometro_id=${pid}`);
      setCfg(c);
      if (c.configs.length === 0) setFormOpen(true); // sin calibración previa → formulario directo
    } catch (ex) { setErr(ex.message); }
  };

  const selP = data?.pesometros?.find((p) => p.id === selPesom);
  const cardSelObj = cfg?.configs?.find((c) => c.id === cardSel) || null;
  // Regla: 1 inicial + 1 corrección. Se bloquea cuando ya existe corrección confirmada.
  const bloqueado = (cfg?.configs || []).some((c) => c.tipo === 'correccion' && c.confirmado);
  const hayCorreccion = (cfg?.configs || []).some((c) => c.tipo === 'correccion');

  const refreshCfg = async () => {
    if (!selPesom || !data?.calibracion) return;
    const d = await api('/api/calibraciones?programa_id=' + sel); setData(d);
    const c = await api(`/api/configs/${data.calibracion.id}?pesometro_id=${selPesom}`); setCfg(c);
  };

  // Fase 1: guardar configuración → se genera la tarjeta
  const saveConfig = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true);
    try {
      const r = await api(`/api/configs/${data.calibracion.id}`, {
        method: 'POST', body: { pesometro_id: selPesom, ...conf },
      });
      setOk(`Configuración ${r.tipo} guardada ✓`);
      setFormOpen(false);
      setConf({ vibrado_fino: '', vibrado_rapido: '', fusion_auto: '' });
      await refreshCfg();
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  // Fase 2: guardar muestreos de la tarjeta seleccionada (pueden quedar casillas vacías)
  const saveMuestreo = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true);
    try {
      await api(`/api/configs/${data.calibracion.id}/muestreo?config_id=${cardSelObj.config_id || cardSelObj.id}`, {
        method: 'POST', body: { valores: muestras },
      });
      setOk(cardSelObj.n_muestreos > 0 ? 'Muestreos actualizados ✓' : 'Muestreos guardados ✓');
      await refreshCfg(); // las casillas conservan la ronda registrada
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  const confirmar = async () => {
    setErr(''); setOk(''); setBusy(true);
    try {
      await api(`/api/configs/${data.calibracion.id}/confirm?config_id=${cardSelObj.config_id || cardSelObj.id}`, { method: 'POST' });
      setOk('✅ Configuración confirmada');
      await refreshCfg();
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  const min = parseFloat(dg.peso_min), max = parseFloat(dg.peso_max);

  return (
    <div>
      <h1>Calibrado de pesómetros · Operador</h1>
      <div className="steps">
        <div className={step >= 1 ? 'on' : ''}>1. Programa</div>
        <div className={step >= 2 ? 'on' : ''}>2. Datos generales</div>
        <div className={step >= 3 ? 'on' : ''}>3. Calibrado de pesómetros</div>
      </div>
      {err && <div className="msg err">{err}</div>}
      {ok && <div className="msg ok">{ok}</div>}

      <form className="card" onSubmit={abrirPrograma}>
        <h2 style={{ marginTop: 0 }}>Programa de producción</h2>
        <div className="row">
          <div>
            <label>Fecha de producción</label>
            <input type="date" value={pf.fecha} onChange={(e) => setPf({ ...pf, fecha: e.target.value })} required />
          </div>
          <div>
            <label>Turno</label>
            <select value={pf.turno} onChange={(e) => setPf({ ...pf, turno: e.target.value })}>
              <option>Turno 1</option>
              <option>Turno 2</option>
            </select>
          </div>
          <div>
            <label>Línea</label>
            <select value={pf.linea_id} onChange={(e) => setPf({ ...pf, linea_id: e.target.value })} required>
              <option value="">— seleccione —</option>
              {lineas.map((l) => <option key={l.id} value={l.id}>{l.codigo}{l.nombre ? ' · ' + l.nombre : ''}</option>)}
            </select>
          </div>
          <div>
            <label>Formato</label>
            <select value={pf.formato_id} onChange={(e) => setPf({ ...pf, formato_id: e.target.value })} required>
              <option value="">— seleccione —</option>
              {formatos.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
            </select>
          </div>
        </div>
        <button style={{ marginTop: 14, width: '100%' }} disabled={busy}>
          {busy ? 'Abriendo…' : 'Abrir / registrar programa'}
        </button>
      </form>

      {progs.length > 0 && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2 style={{ marginTop: 0 }}>Programas recientes</h2>
          <div className="muted" style={{ marginBottom: 8 }}>Abra un programa existente para continuar su calibrado.</div>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead><tr><th>Fecha</th><th>Turno</th><th>Línea</th><th>Formato</th><th>Creado por</th><th /></tr></thead>
              <tbody>
                {progs.slice(0, 12).map((p) => (
                  <tr key={p.id} style={String(p.id) === sel ? { background: 'var(--green-soft)' } : null}>
                    <td>{String(p.fecha).slice(0, 10)}</td><td>{p.turno}</td><td>{p.linea}</td><td>{p.formato}</td><td>{p.created_by}</td>
                    <td><button type="button" className="btn-outline" style={{ padding: '4px 10px' }} onClick={() => cargarPrograma(p)}>Abrir</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {sel && data && (
        <form className="card" style={{ marginTop: 12 }} onSubmit={saveDG}>
          <h2>Datos generales</h2>
          <div className="row">
            <div>
              <label>Controlador</label>
              <select value={dg.controlador_id} onChange={(e) => setDg({ ...dg, controlador_id: e.target.value })}>
                <option value="">— seleccione —</option>
                {controladores.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
              </select>
            </div>
            <div><label>Peso objetivo (g)</label><input type="number" step="0.01" min="0" value={dg.peso_objetivo} onChange={(e) => setDg({ ...dg, peso_objetivo: e.target.value })} /></div>
            <div><label>Peso mínimo (g)</label><input type="number" step="0.01" min="0" value={dg.peso_min} onChange={(e) => setDg({ ...dg, peso_min: e.target.value })} /></div>
            <div><label>Peso máximo (g)</label><input type="number" step="0.01" min="0" value={dg.peso_max} onChange={(e) => setDg({ ...dg, peso_max: e.target.value })} /></div>
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            Rango de referencia para calificar los muestreos: [{dg.peso_min || '—'} g; {dg.peso_max || '—'} g]
          </div>
          <button style={{ marginTop: 12, width: '100%' }} disabled={busy}>Guardar datos generales</button>
        </form>
      )}

      {sel && data?.calibracion && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Pesómetros · Línea {data.programa.linea_codigo}</h2>
          <div className="muted" style={{ margin: '4px 0 10px' }}>
            1) Configure cada pesómetro · 2) luego vuelva a seleccionarlos uno por uno para registrar los muestreos.
          </div>
          <div className="ctl-grid">
            {data.pesometros.map((p) => {
              const c = lastOf(p.id);
              const nCfg = (data.configs || []).filter((x) => x.pesometro_id === p.id).length;
              const t = c ? (c.tipo === 'correccion' ? 'corr.' : 'inicial') : '';
              const cls = c?.confirmado ? 'ok' : t ? 'bad' : '';
              return (
                <button key={p.id} className="btn-outline" style={{ textAlign: 'left', borderColor: selPesom === p.id ? 'var(--blue)' : undefined }} onClick={() => openPesometro(p.id)}>
                  <b>Pesómetro {p.codigo}</b><br />
                  {c ? (
                    <span>
                      <span className={`tag ${cls}`}>{t}</span>
                      {c.confirmado && <span className="tag ok">✓ listo</span>}
                      <span className="muted">{nCfg} config · {c.n_muestreos > 0 ? 'con muestreo' : 'sin muestreo'}</span>
                    </span>
                  ) : (
                    <span className="muted">sin configurar</span>
                  )}
                </button>
              );
            })}
          </div>
          {data.pesometros.length === 0 && <div className="msg err">La línea seleccionada no tiene pesómetros configurados en el maestro.</div>}
        </div>
      )}

      {selP && data?.calibracion && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Pesómetro {selP.codigo}</h2>

          {/* Tarjetas de configuraciones registradas */}
          {cfg?.configs?.length > 0 && (
            <div className="ctl-grid" style={{ margin: '10px 0' }}>
              {cfg.configs.map((c) => (
                <button key={c.id} className="btn-outline" style={{ textAlign: 'left', borderColor: cardSel === c.id ? 'var(--blue)' : undefined, borderWidth: cardSel === c.id ? 2 : 1 }}
                  onClick={() => {
                    setCardSel(c.id); setOk(''); setErr('');
                    // precargar la ronda de muestreos registrada (una por configuración)
                    const vals = (c.ultimo_muestreo || []).map((v) => (v == null ? '' : String(v)));
                    setMuestras([...vals, ...Array(Math.max(0, 10 - vals.length)).fill('')].slice(0, 10));
                  }}>
                  <b>{c.tipo === 'inicial' ? 'Configuración inicial' : 'Corrección'}</b><br />
                  <span className="muted">fino {c.vibrado_fino} · rápido {c.vibrado_rapido} · fusión {c.fusion_auto}</span><br />
                  <span className={`tag ${c.n_muestreos > 0 ? 'ok' : ''}`} style={c.n_muestreos > 0 ? {} : { background: 'var(--card2)' }}>
                    {c.n_muestreos > 0 ? 'con muestreo' : 'sin muestreo'}
                  </span>
                  {c.confirmado && <span className="tag ok">✓ confirmada</span>}
                </button>
              ))}
            </div>
          )}

          {/* Fase 1: formulario (directo si no hay configuraciones, o tras "+ Nueva configuración") */}
          {formOpen ? (
            <form onSubmit={saveConfig}>
              <h2 style={{ marginTop: 0 }}>{hayCorreccion ? 'Actualizar corrección' : cfg?.configs?.length ? 'Nueva configuración (corrección)' : 'Configuración inicial'}</h2>
              <div className="row">
                {[['vibrado_fino', 'Vibrado fino'], ['vibrado_rapido', 'Vibrado rápido'], ['fusion_auto', 'Fusión automática']].map(([k, label]) => (
                  <div key={k}>
                    <label>{label}</label>
                    <input type="number" step="0.01" min="0" value={conf[k]} onChange={(e) => setConf({ ...conf, [k]: e.target.value })} required />
                  </div>
                ))}
              </div>
              <button style={{ marginTop: 10, width: '100%' }} disabled={busy}>Guardar configuración</button>
            </form>
          ) : (
            cfg && cfg.configs.length > 0 && (
              bloqueado ? (
                <div className="muted">Este pesómetro ya tiene su configuración inicial y corrección confirmadas. No se admiten más configuraciones.</div>
              ) : (
                <button className="btn-outline" style={{ width: '100%' }} onClick={() => { setFormOpen(true); setCardSel(null); setOk(''); setErr(''); }}>
                  + Nueva configuración {hayCorreccion ? '(actualizar corrección)' : '(corrección)'}
                </button>
              )
            )
          )}

          {/* Fase 2: tarjeta seleccionada → valores arriba + muestreos abajo */}
          {cardSelObj && (
            <div style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
              <h2 style={{ marginTop: 0 }}>{cardSelObj.tipo === 'inicial' ? 'Configuración inicial' : 'Corrección'} · valores registrados</h2>
              <div className="row">
                <div><label>Vibrado fino</label><div className="pill">{cardSelObj.vibrado_fino}</div></div>
                <div><label>Vibrado rápido</label><div className="pill">{cardSelObj.vibrado_rapido}</div></div>
                <div><label>Fusión automática</label><div className="pill">{cardSelObj.fusion_auto}</div></div>
              </div>

              <form onSubmit={saveMuestreo} style={{ marginTop: 12 }}>
                <h2>Muestreo de clamshells (10) · rango [{min || '—'}; {max || '—'}]</h2>
                <div className="grid" style={{ gridTemplateColumns: 'repeat(5,1fr)' }}>
                  {muestras.map((v, i) => (
                    <input key={i} type="number" step="0.01" min="0" className={'cell-in ' + rangeClass(v, min, max)}
                      placeholder={(min && max ? `${min}–${max}` : '')} disabled={cardSelObj.confirmado}
                      value={v} onChange={(e) => { const c = [...muestras]; c[i] = e.target.value; setMuestras(c); }} />
                  ))}
                </div>
                <div className="muted" style={{ marginTop: 6 }}>
                  {cardSelObj.confirmado
                    ? 'Configuración confirmada: la ronda de muestreos ya no puede modificarse.'
                    : '🟩 dentro de rango · 🟥 fuera de rango · no es obligatorio llenar las 10 casillas · una sola ronda por configuración'}
                </div>
                {!cardSelObj.confirmado && (
                  <button style={{ marginTop: 10, width: '100%' }} disabled={busy}>
                    {cardSelObj.n_muestreos > 0 ? 'Actualizar muestreos' : 'Guardar muestreos'}
                  </button>
                )}
              </form>

              {!cardSelObj.confirmado && cardSelObj.n_muestreos > 0 && (
                <button className="btn-ok" style={{ marginTop: 10, width: '100%' }} disabled={busy} onClick={confirmar}>
                  ✅ Confirmar configuración
                </button>
              )}
              {cardSelObj.confirmado && <div className="msg ok" style={{ marginTop: 10 }}>Esta configuración está confirmada. 🎉</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
